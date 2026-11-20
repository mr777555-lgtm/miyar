import { PrismaAdapter } from "@next-auth/prisma-adapter";
import { compare } from "bcryptjs";
import NextAuth, { type NextAuthOptions } from "next-auth";
import CredentialsProvider from "next-auth/providers/credentials";
import { z } from "zod";
import { prisma } from "./prisma";
import { logSecurityEvent, requestContext } from "./security/audit";
import { ipAllowed } from "./security/edge";

const loginSchema = z.object({
  email: z.string().email(),
  password: z.string().min(1),
});

export const authOptions: NextAuthOptions = {
  adapter: PrismaAdapter(prisma),
  session: { strategy: "jwt", maxAge: 8 * 60 * 60 },
  pages: { signIn: "/login" },
  providers: [
    CredentialsProvider({
      name: "credentials",
      credentials: {
        email: { label: "البريد الإلكتروني", type: "email" },
        password: { label: "كلمة المرور", type: "password" },
      },
      async authorize(credentials) {
        const ctx = await requestContext();
        const fail = async (detail: string) => {
          await logSecurityEvent({
            type: "LOGIN_FAILED",
            severity: "warning",
            detail,
            source: "auth",
            ...ctx,
          });
          return null;
        };

        const parsed = loginSchema.safeParse(credentials);
        if (!parsed.success) return fail("بيانات دخول غير صالحة");

        // حظر ديناميكي من مركز الأمان (إضافةً إلى فحص الـ middleware)
        try {
          const blocks = await prisma.firewallRule.findMany({
            where: { enabled: true, kind: "IP_BLOCK" },
            select: { value: true },
          });
          if (blocks.length && !ipAllowed(ctx.ip, [], [], blocks.map((b) => b.value))) {
            await logSecurityEvent({
              type: "IP_BLOCKED",
              severity: "critical",
              detail: `محاولة دخول من عنوان محظور: ${ctx.ip}`,
              source: "auth",
              ...ctx,
            });
            return null;
          }
        } catch {
          /* تعذّر قراءة القواعد لا يمنع الدخول — الـ middleware ما زال يعمل */
        }

        const user = await prisma.user.findUnique({
          where: { email: parsed.data.email },
        });
        if (!user || !user.isActive) return fail(`محاولة دخول بحساب غير نشط: ${user?.id ?? "unknown"}`);

        const valid = await compare(parsed.data.password, user.passwordHash);
        if (!valid) return fail(`كلمة مرور خاطئة للمستخدم: ${user.id}`);

        await prisma.user.update({
          where: { id: user.id },
          data: { lastLoginAt: new Date() },
        });
        await logSecurityEvent({
          type: "LOGIN_SUCCESS",
          severity: "info",
          detail: `دخول ناجح: ${user.id}`,
          source: "auth",
          tenantId: user.tenantId,
          ...ctx,
        });

        return {
          id: user.id,
          name: user.name,
          email: user.email,
          role: user.role,
          tenantId: user.tenantId,
          branchId: user.branchId,
        };
      },
    }),
  ],
  callbacks: {
    async jwt({ token, user }) {
      if (user) {
        token.id = user.id;
        token.role = user.role;
        token.tenantId = user.tenantId;
        token.branchId = user.branchId;
      }
      return token;
    },
    async session({ session, token }) {
      if (session.user) {
        session.user.id = token.id as string;
        session.user.role = token.role;
        session.user.tenantId = token.tenantId as string;
        session.user.branchId = token.branchId ?? null;
      }
      return session;
    },
  },
  secret: process.env.NEXTAUTH_SECRET,
};

export default NextAuth(authOptions);
