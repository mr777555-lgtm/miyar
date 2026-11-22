import type { UserRole } from "@prisma/client";
import type { DefaultSession } from "next-auth";

declare module "next-auth" {
  interface Session {
    user: {
      id: string;
      role: UserRole;
      /** الشركة الأساسية للمستخدم (من قاعدة البيانات) */
      tenantId: string;
      /** الشركة النشطة حالياً في هذه الجلسة — قد تختلف بعد التبديل */
      activeTenantId: string;
      branchId: string | null;
      isPlatformAdmin: boolean;
    } & DefaultSession["user"];
  }

  interface User {
    role: UserRole;
    tenantId: string;
    activeTenantId?: string;
    branchId: string | null;
    isPlatformAdmin?: boolean;
  }
}

declare module "next-auth/jwt" {
  interface JWT {
    id: string;
    role: UserRole;
    tenantId: string;
    activeTenantId: string;
    branchId: string | null;
    isPlatformAdmin?: boolean;
  }
}
