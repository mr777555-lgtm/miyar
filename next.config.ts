import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  reactStrictMode: true,
  poweredByHeader: false,
  output: "standalone",
  // مهم: /pump/ يجب أن يُخدَم كما هو وإلا تصبح مسارات Streamlit النسبية (/pump/static) خاطئة
  skipTrailingSlashRedirect: true,
  // أداة التصميم تُخدَم من نفس الأصل حتى تعمل من أجهزة الشبكة دون كشف المنفذ 8501
  async rewrites() {
    return {
      beforeFiles: [
        // صريح حتى لا يُعاد توجيه /pump/ إلى /pump ثم إلى منفذ Streamlit
        { source: "/pump/", destination: "http://127.0.0.1:8501/pump/" },
        { source: "/pump", destination: "http://127.0.0.1:8501/pump/" },
        { source: "/pump/:path*", destination: "http://127.0.0.1:8501/pump/:path*" },
        // حزم Streamlit تطلب /static و /_stcore كمسارات مطلقة من جذر الأصل
        { source: "/static/:path*", destination: "http://127.0.0.1:8501/pump/static/:path*" },
        { source: "/_stcore/:path*", destination: "http://127.0.0.1:8501/pump/_stcore/:path*" },
        { source: "/favicon.png", destination: "http://127.0.0.1:8501/pump/favicon.png" },
      ],
    };
  },
  experimental: {
    serverActions: {
      bodySizeLimit: "2mb",
    },
  },
};

export default nextConfig;
