import { useEffect } from "react";
import { toast, Toaster } from "sonner";
import { useAccess } from "@/access";
import { acceptInviteNow, rememberInvite, useCloud } from "@/cloud/session";
import { CloseWeekDialog } from "@/components/CloseWeekDialog";
import { ErrorScreen, LoadingScreen, LoginScreen, NoOrgScreen } from "@/components/CloudScreens";
import { EmployeeForm } from "@/components/EmployeeForm";
import { OrgWizard } from "@/components/OrgWizard";
import { Shell } from "@/components/Shell";
import { Welcome } from "@/components/Welcome";
import { go, useRoute, type Route } from "@/lib/router";
import { AdminPage } from "@/pages/Admin";
import { ArchivePage } from "@/pages/Archive";
import { EmployeesPage } from "@/pages/Employees";
import { MembersPage } from "@/pages/Members";
import { OverviewPage } from "@/pages/Overview";
import { PayoutsPage } from "@/pages/Payouts";
import { PremiumReportPage } from "@/pages/PremiumReport";
import { PublicWeekPage } from "@/pages/PublicWeek";
import { ReportPage } from "@/pages/Report";
import { ReportArchivePage } from "@/pages/ReportArchive";
import { SettingsPage } from "@/pages/Settings";
import { WeekPage } from "@/pages/Week";
import { useStore } from "@/store";
import { useThemeSync } from "@/branding";

export function App() {
  const route = useRoute();
  const status = useCloud((s) => s.status);
  const onboarded = useStore((s) => s.onboarded !== false);
  // Публичная страница сама ставит тему организации, опубликовавшей ссылку
  useThemeSync(route.name === "p" ? null : undefined);

  useEffect(() => {
    void useCloud.getState().init();
  }, []);

  // Ссылка-приглашение: до входа запоминаем, после входа принимаем
  useEffect(() => {
    if (route.name !== "invite" || !route.id || status === "off") return;
    if (status === "signedOut") rememberInvite(route.id);
    else if (status === "ready" || status === "noOrg") {
      const token = route.id;
      go({ name: "week" });
      acceptInviteNow(token).catch((e) => toast.error((e as Error).message));
    }
  }, [route, status]);

  let body;
  if (route.name === "p" && route.id) {
    // Публичная ссылка на итог: открывается без входа
    body = <PublicWeekPage token={route.id} />;
  } else if (status === "off") {
    body = onboarded ? <Main route={route} /> : <Welcome />;
  } else if (status === "loading") body = <LoadingScreen />;
  else if (status === "signedOut") body = <LoginScreen invited={route.name === "invite"} />;
  else if (status === "error") body = <ErrorScreen />;
  else if (status === "noOrg") body = route.name === "admin" ? <AdminOnly /> : <NoOrgScreen />;
  else body = <Main route={route} />;

  return (
    <>
      {body}
      <OrgWizard />
      <Toaster
        theme="dark"
        position="bottom-right"
        toastOptions={{
          style: {
            background: "rgb(16 19 28 / 0.95)",
            border: "1px solid rgb(255 255 255 / 0.08)",
            color: "#eef0f6",
            backdropFilter: "blur(12px)",
          },
        }}
      />
    </>
  );
}

/** Без организаций суперадмину/админу всё равно нужна админ-панель. */
function AdminOnly() {
  return (
    <div className="mx-auto max-w-[1200px] px-4 py-8 md:px-8">
      <AdminPage />
    </div>
  );
}

function Main({ route }: { route: Route }) {
  const a = useAccess();
  // Начальник отдела видит только ввод
  const allowed =
    a.role === "head"
      ? route.name === "week" || (route.name === "admin" && !!a.platform)
      : route.name === "members"
        ? a.manageMembers
        : route.name === "admin"
          ? !!a.platform
          : route.name === "report" || route.name === "reports"
            ? a.report
            : route.name !== "invite" && route.name !== "p";
  useEffect(() => {
    if (!allowed) go({ name: a.role === "head" ? "week" : "overview" });
  }, [allowed, a.role]);
  if (!allowed) return null;

  return (
    <>
      <Shell route={route}>
        {route.name === "overview" && <OverviewPage />}
        {route.name === "week" && <WeekPage />}
        {route.name === "premiums" && <PremiumReportPage />}
        {route.name === "payouts" && <PayoutsPage />}
        {route.name === "archive" && <ArchivePage id={route.id} />}
        {route.name === "report" && <ReportPage week={route.id} />}
        {route.name === "reports" && <ReportArchivePage />}
        {route.name === "employees" && <EmployeesPage id={route.id} />}
        {route.name === "settings" && <SettingsPage tab={route.tab} />}
        {route.name === "members" && <MembersPage />}
        {route.name === "admin" && <AdminPage />}
      </Shell>
      <CloseWeekDialog />
      <EmployeeForm />
    </>
  );
}
