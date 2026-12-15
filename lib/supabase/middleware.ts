import { isLeaveStaffId } from "@/lib/leave/rules";
import { isActiveStaff } from "@/lib/leave/staff-status";
import { createClient } from "@supabase/supabase-js";
import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";
import {
  isWebsiteTesterPathAllowed,
  isWebsiteTesterRole
} from "@/lib/auth/website-tester";

async function portalAccess(userId: string) {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const secret = process.env.SUPABASE_SECRET_KEY;
  if (!url || !secret) return null;

  const admin = createClient(url, secret, {
    auth: { persistSession: false, autoRefreshToken: false }
  });
  const [profile, staff] = await Promise.all([
    admin.from("profiles").select("role, status").eq("id", userId).maybeSingle(),
    admin.from("leave_staff").select("leave_date").eq("user_id", userId).maybeSingle()
  ]);
  if (staff.error || profile.error) return null;
  return { role: profile.data?.role ?? null, departed: isLeaveStaffId(userId) && !isActiveStaff({ ...staff.data, status: profile.data?.status }) };
}

export async function updateSession(request: NextRequest) {
  const { pathname } = request.nextUrl;
  if (pathname === "/api/leave/mail-action") return NextResponse.next();
  let supabaseResponse = NextResponse.next({ request });

  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
  if (!url || !key) {
    return pathname === "/departed" ? NextResponse.redirect(new URL("/", request.url), 303) : supabaseResponse;
  }

  const supabase = createServerClient(url, key, {
    cookies: {
      getAll() {
        return request.cookies.getAll();
      },
      setAll(cookiesToSet) {
        cookiesToSet.forEach(({ name, value }) => {
          request.cookies.set(name, value);
        });
        supabaseResponse = NextResponse.next({ request });
        cookiesToSet.forEach(({ name, value, options }) => {
          supabaseResponse.cookies.set(name, value, options);
        });
      }
    }
  });

  const {
    data: { user }
  } = await supabase.auth.getUser();

  if (!user && pathname === "/departed") return NextResponse.redirect(new URL("/", request.url), 303);
  if (user) {
    const access = await portalAccess(user.id);
    if (!access) return new NextResponse("재직 여부를 확인하지 못했습니다. 잠시 후 다시 시도해 주세요.", { status: 503 });
    if (access.departed) {
      if (pathname === "/departed") {
        await supabase.auth.signOut({ scope: "local" });
        return supabaseResponse;
      }
      if (pathname.startsWith("/api/")) return NextResponse.json({ error: "퇴사 처리된 계정입니다" }, { status: 403 });
      return NextResponse.redirect(new URL("/departed", request.url), 303);
    }
    if (pathname === "/departed") return NextResponse.redirect(new URL("/", request.url), 303);
    const { role } = access;
    if (isWebsiteTesterRole(role)) {
      // 허용: /website · /issues · /api/issues 등. 설정·라이선스·물품창고·아르테·트렌드레이더는 막음.
      if (!isWebsiteTesterPathAllowed(pathname)) {
        const redirectUrl = request.nextUrl.clone();
        redirectUrl.pathname = "/website";
        redirectUrl.search = "";
        return NextResponse.redirect(redirectUrl);
      }
    }
  }

  return supabaseResponse;
}
