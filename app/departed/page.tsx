import { Suspense } from "react";
import { LoginForm } from "../login-form";

export default function DepartedPage() {
  return <Suspense><LoginForm departed /></Suspense>;
}
