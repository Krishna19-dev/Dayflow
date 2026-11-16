import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireAdmin } from "@/lib/auth";
import { LeaveStatus, AttendanceStatus, LeaveType } from "@prisma/client";
import { z } from "zod";

const reviewSchema = z.object({
  status: z.enum(["APPROVED", "REJECTED"]),
  reviewComment: z.string().optional().nullable(),
});

/** Returns working days for a range, respecting workingDaysPerWeek (5, 6, or 7). */
function isWorkingDay(date: Date, workingDaysPerWeek: number): boolean {
  const day = date.getUTCDay(); // 0=Sun, 6=Sat
  if (workingDaysPerWeek === 7) return true;
  if (workingDaysPerWeek === 6) return day !== 0; // Mon-Sat
  return day !== 0 && day !== 6; // Mon-Fri (default 5-day week)
}

export async function PUT(
  request: Request,
  { params }: { params: { id: string } }
) {
  try {
    const { session, error } = await requireAdmin();
    if (error) return error;

    const { id } = params;
    const body = await request.json();
    const result = reviewSchema.safeParse(body);

    if (!result.success) {
      return NextResponse.json(
        { error: result.error.errors[0].message },
        { status: 400 }
      );
    }

    const { status, reviewComment } = result.data;

    // Fetch the leave request with employee salary info (for workingDaysPerWeek)
    const leaveRequest = await prisma.leaveRequest.findUnique({
      where: { id },
      include: {
        employee: {
          include: { salaryInfo: { select: { workingDaysPerWeek: true } } },
        },
      },
    });

    if (!leaveRequest) {
      return NextResponse.json(
        { error: "Leave request not found" },
        { status: 404 }
      );
    }

    if (leaveRequest.status !== LeaveStatus.PENDING) {
      return NextResponse.json(
        { error: `This leave request has already been ${leaveRequest.status.toLowerCase()}` },
        { status: 400 }
      );
    }

    // --- Re-check balance at approval time (guards race conditions) ---
    if (status === "APPROVED" && leaveRequest.leaveType !== LeaveType.UNPAID_LEAVE) {
      const allocation = await prisma.leaveAllocation.findUnique({
        where: {
          employeeId_leaveType: {
            employeeId: leaveRequest.employeeId,
            leaveType: leaveRequest.leaveType,
          },
        },
      });
      const remaining = (allocation?.totalAllocated ?? 0) - (allocation?.used ?? 0);
      if (remaining < leaveRequest.allocationDays) {
        return NextResponse.json(
          {
            error: `Cannot approve: employee only has ${remaining} day(s) remaining for ${leaveRequest.leaveType.replace(/_/g, " ")}, but this request is for ${leaveRequest.allocationDays} days.`,
          },
          { status: 400 }
        );
      }
    }

    const workingDaysPerWeek = leaveRequest.employee.salaryInfo?.workingDaysPerWeek ?? 5;

    // Build attendance dates upfront (outside transaction for clarity)
    const attendanceDates: Date[] = [];
    if (status === "APPROVED") {
      const curDate = new Date(leaveRequest.startDate);
      const endDate = new Date(leaveRequest.endDate);
      while (curDate <= endDate) {
        if (isWorkingDay(curDate, workingDaysPerWeek)) {
          attendanceDates.push(
            new Date(Date.UTC(curDate.getUTCFullYear(), curDate.getUTCMonth(), curDate.getUTCDate()))
          );
        }
        curDate.setUTCDate(curDate.getUTCDate() + 1);
      }
    }

    // --- Atomic transaction: update status + allocation + attendance ---
    const updated = await prisma.$transaction(async (tx) => {
      // 1. Update leave request status
      const updatedLeave = await tx.leaveRequest.update({
        where: { id },
        data: {
          status: status as LeaveStatus,
          reviewedById: session.id,
          reviewComment: reviewComment || null,
        },
      });

      if (status === "APPROVED") {
        // 2. Increment used balance (for paid leave types)
        if (leaveRequest.leaveType !== LeaveType.UNPAID_LEAVE) {
          await tx.leaveAllocation.updateMany({
            where: {
              employeeId: leaveRequest.employeeId,
              leaveType: leaveRequest.leaveType,
            },
            data: {
              used: { increment: leaveRequest.allocationDays },
            },
          });
        }

        // 3. Upsert attendance records for working days in range
        for (const dateOnly of attendanceDates) {
          await tx.attendance.upsert({
            where: {
              employeeId_date: {
                employeeId: leaveRequest.employeeId,
                date: dateOnly,
              },
            },
            create: {
              employeeId: leaveRequest.employeeId,
              date: dateOnly,
              status: AttendanceStatus.LEAVE,
              workHours: 0,
              extraHours: 0,
            },
            update: {
              status: AttendanceStatus.LEAVE,
              workHours: 0,
              extraHours: 0,
            },
          });
        }
      }

      return updatedLeave;
    });

    return NextResponse.json({
      success: true,
      message: `Leave request ${status.toLowerCase()} successfully`,
      leaveRequest: updated,
    });
  } catch (error) {
    console.error("PUT /api/leaves/[id]/review error:", error);
    return NextResponse.json(
      { error: "Failed to review leave request" },
      { status: 500 }
    );
  }
}