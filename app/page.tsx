import { Suspense } from "react";
import { LoginForm } from "./login-form";

export default function LoginPage() {
  return (
    <Suspense
      fallback={
        <main className="grid min-h-screen place-items-center">
          <p className="text-sm text-slate-600">로딩 중…</p>
        </main>
      }
    >
      <LoginForm />
    </Suspense>
  );
}
