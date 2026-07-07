import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "造境 · AI 3D 生成预览",
  description: "面向公司内部工程师的 AI 3D 模型生成、预览、资产管理与分享工具。",
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="zh-CN">
      <body>{children}</body>
    </html>
  );
}
