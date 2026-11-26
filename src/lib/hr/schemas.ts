import { z } from "zod";
import { parseDay, parseMonth } from "./payroll";

const day = z.string().refine((value) => parseDay(value) !== null, "تاريخ غير صالح");
const money = z.coerce.number().int().min(0).max(100_000_000);
const optionalText = (max: number) => z.string().trim().max(max).optional().or(z.literal(""));

export const employeeSchema = z.object({
  employeeNumber: z.string().trim().min(1).max(40),
  nameAr: z.string().trim().min(1).max(160),
  name: optionalText(160),
  nationalId: optionalText(20),
  jobTitle: z.string().trim().min(1).max(120),
  department: optionalText(120),
  phone: optionalText(40),
  email: z.string().trim().email().max(160).optional().or(z.literal("")),
  hireDate: day,
  status: z.enum(["ACTIVE", "INACTIVE", "TERMINATED"]).optional(),
  salaryCents: money,
  branchId: z.string().uuid().optional().nullable(),
});

export const employeeUpdateSchema = employeeSchema.partial();

export const contractSchema = z.object({
  employeeId: z.string().uuid(),
  contractType: z.enum(["INDEFINITE", "FIXED_TERM"]).default("INDEFINITE"),
  position: z.string().trim().min(1).max(120),
  startDate: day,
  endDate: day.optional().nullable(),
  salaryCents: money,
  notes: optionalText(2000),
}).refine(
  (value) => !value.endDate || parseDay(value.endDate)! >= parseDay(value.startDate)!,
  { message: "تاريخ نهاية العقد يجب أن يكون بعد بدايته", path: ["endDate"] },
);

export const contractUpdateSchema = z.object({
  status: z.enum(["ACTIVE", "EXPIRED", "TERMINATED"]),
});

export const leaveSchema = z.object({
  employeeId: z.string().uuid(),
  type: z.enum(["ANNUAL", "SICK", "UNPAID", "OTHER"]).default("ANNUAL"),
  startDate: day,
  endDate: day,
  reason: optionalText(2000),
}).refine(
  (value) => parseDay(value.endDate)! >= parseDay(value.startDate)!,
  { message: "تاريخ نهاية الإجازة يجب أن يكون بعد بدايتها", path: ["endDate"] },
);

export const leaveStatusSchema = z.object({
  status: z.enum(["APPROVED", "REJECTED"]),
});

export const attendanceSchema = z.object({
  employeeId: z.string().uuid(),
  date: day,
  status: z.enum(["PRESENT", "ABSENT", "LATE", "LEAVE"]).default("PRESENT"),
  minutes: z.coerce.number().int().min(0).max(1440).default(0),
  notes: optionalText(500),
});

export const payrollRunSchema = z.object({
  month: z.string().refine((value) => parseMonth(value) !== null, "الشهر يجب أن يكون بصيغة YYYY-MM"),
  adjustments: z.record(z.string(), z.object({
    allowancesCents: z.coerce.number().int().min(0).max(100_000_000).optional(),
    deductionsCents: z.coerce.number().int().min(0).max(100_000_000).optional(),
    note: optionalText(500),
  })).optional(),
});
