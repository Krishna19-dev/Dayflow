import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireAuth } from "@/lib/auth";
import { AttendanceStatus } from "@prisma/client";

/** Returns a UTC Date representing midnight of the given wall-clock date in IST (UTC+5:30). */
function getISTDateOnly(now: Date): Date {
  // IST offset is +330 minutes
  const IST_OFFSET_MS = 5.5 * 60 * 60 * 1000;
  const istNow = new Date(now.getTime() + IST_OFFSET_MS);
  // Zero out time in IST space, then convert back to UTC for Prisma storage
  return new Date(Date.UTC(istNow.getUTCFullYear(), istNow.getUTCMonth(), istNow.getUTCDate()));
}

export async function POST() {
  try {
    const { session, error } = await requireAuth();
    if (error) return error;

    const now = new Date();
    const today = getISTDateOnly(now);

    // Check if attendance already exists for today
    const existing = await prisma.attendance.findUnique({
      where: {
        employeeId_date: {
          employeeId: session.id,
          date: today,
        },
      },
    });

    if (existing && existing.checkInTime) {
      return NextResponse.json(
        {
          error: "You have already checked in today at " +
            new Date(existing.checkInTime).toLocaleTimeString("en-IN", {
              timeZone: "Asia/Kolkata",
              hour: "2-digit",
              minute: "2-digit",
            }),
          attendance: existing,
        },
        { status: 400 }
      );
    }

    const attendance = await prisma.attendance.upsert({
      where: {
        employeeId_date: {
          employeeId: session.id,
          date: today,
        },
      },
      create: {
        employeeId: session.id,
        date: today,
        checkInTime: now,
        status: AttendanceStatus.PRESENT,
      },
      update: {
        checkInTime: now,
        status: AttendanceStatus.PRESENT,
      },
    });

    return NextResponse.json({
      success: true,
      message: "Checked in successfully",
      attendance,
    });
  } catch (error) {
    console.error("POST /api/attendance/checkin error:", error);
    return NextResponse.json(
      { error: "Failed to process check-in" },
      { status: 500 }
    );
  }
}
