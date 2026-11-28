import { Building2, LogOut, Mail, RefreshCw, ShieldCheck } from "lucide-react";
import { motion } from "motion/react";
import type { ReactNode } from "react";
import { useCloud } from "@/cloud/session";
import { go } from "@/lib/router";
import { useUi } from "@/uiStore";
import { Button } from "./ui";

function Frame({ children }: { children: ReactNode }) {
  return (
    <div className="relative flex min-h-full items-center justify-center px-4 py-12">
      <div className="aurora" />
      <motion.div
        initial={{ opacity: 0, y: 10 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.35 }}
        className="relative w-full max-w-[460px] text-center"
      >
        <div className="mx-auto mb-6 grid size-14 place-items-center rounded-2xl bg-gradient-to-br from-[#9a7dff] to-[#22d3ee] shadow-[0_12px_40px_-10px_rgb(139_108_255/0.9)]">
          <svg width="26" height="26" viewBox="0 0 32 32" fill="none">
            <path d="M9 24V8h8a5 5 0 0 1 0 10H9" stroke="white" strokeWidth="3.5" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
        </div>
        {children}
      </motion.div>
    </div>
  );
}

const DiscordIcon = () => (
  <svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor" aria-hidden>
    <path d="M20.3 4.4A19.8 19.8 0 0 0 15.4 3l-.2.5a18 18 0 0 1 4.4 1.5 16.4 16.4 0 0 0-14.9 0A18 18 0 0 1 9 3.5L8.8 3a19.8 19.8 0 0 0-4.9 1.5C.8 9.1 0 13.6.4 18.1a19.9 19.9 0 0 0 6 3l1.3-2.1a12.8 12.8 0 0 1-2-1l.5-.4a14.2 14.2 0 0 0 12.2 0l.5.4c-.6.4-1.3.7-2 1l1.3 2.1a19.8 19.8 0 0 0 6-3c.5-5.2-.8-9.7-3.9-13.7ZM8.7 15.4c-1.2 0-2.1-1.1-2.1-2.4s.9-2.4 2.1-2.4 2.2 1.1 2.1 2.4c0 1.3-.9 2.4-2.1 2.4Zm6.6 0c-1.2 0-2.1-1.1-2.1-2.4s.9-2.4 2.1-2.4 2.2 1.1 2.1 2.4c0 1.3-.9 2.4-2.1 2.4Z" />
  </svg>
);

export function LoginScreen({ invited }: { invited?: boolean }) {
  const signIn = useCloud((s) => s.signIn);
  return (
    <Frame>
      <h1 className="text-[32px] font-semibold tracking-tight">
        <span className="text-gradient">Payout</span>
      </h1>
      <p className="mt-2 text-sm text-fg-2">
        {invited ? "Вас пригласили в организацию. Войдите — приглашение примется автоматически." : "Учёт и выдача премий для фракций и организаций."}
      </p>
      <Button
        size="lg"
        className="mt-8 w-full !bg-[#5865F2] !text-white hover:!brightness-110"
        onClick={() => void signIn()}
      >
        <DiscordIcon /> Войти через Discord
      </Button>
      <p className="mt-4 text-xs text-muted">
        Приложение получит только ваш ник и аватар. Ботов на сервер добавлять не нужно.
      </p>
    </Frame>
  );
}

export function LoadingScreen() {
  return (
    <Frame>
      <div className="mx-auto h-1 w-40 overflow-hidden rounded-full bg-white/[0.06]">
        <motion.div
          className="h-full w-1/3 rounded-full bg-gradient-to-r from-accent to-accent-2"
          animate={{ x: ["-100%", "300%"] }}
          transition={{ duration: 1.1, repeat: Infinity, ease: "easeInOut" }}
        />
      </div>
      <p className="mt-4 text-sm text-muted">Загружаю данные…</p>
    </Frame>
  );
}

export function NoOrgScreen() {
  const user = useCloud((s) => s.user);
  const platform = useCloud((s) => s.platformRole);
  const signOut = useCloud((s) => s.signOut);
  const setUi = useUi((s) => s.set);
  return (
    <Frame>
      <h1 className="text-2xl font-semibold tracking-tight">Привет, {user?.name}</h1>
      {platform ? (
        <>
          <p className="mt-2 text-sm text-fg-2">
            Вы {platform === "superadmin" ? "суперадмин" : "админ"} платформы. Организаций пока нет.
          </p>
          <div className="mt-8 flex flex-col gap-2">
            {platform === "superadmin" && (
              <Button variant="primary" size="lg" onClick={() => setUi({ wizard: true })}>
                <Building2 size={17} /> Создать организацию
              </Button>
            )}
            <Button size="lg" onClick={() => go({ name: "admin" })}>
              <ShieldCheck size={17} /> Админ-панель
            </Button>
          </div>
        </>
      ) : (
        <>
          <p className="mt-2 text-sm text-fg-2">
            Вы пока не состоите ни в одной организации. Попросите лидера или заместителя прислать ссылку-приглашение и откройте её.
          </p>
          <div className="mt-6 flex items-center justify-center gap-2 rounded-xl border border-white/[0.07] bg-white/[0.03] p-3 text-xs text-muted">
            <Mail size={14} /> Ссылка выглядит так: …/#/invite/…
          </div>
        </>
      )}
      <Button variant="ghost" className="mt-6" onClick={() => void signOut()}>
        <LogOut size={15} /> Выйти
      </Button>
    </Frame>
  );
}

export function ErrorScreen() {
  const error = useCloud((s) => s.error);
  const refresh = useCloud((s) => s.refresh);
  const signOut = useCloud((s) => s.signOut);
  return (
    <Frame>
      <h1 className="text-xl font-semibold">Не удалось загрузить данные</h1>
      <p className="mt-2 break-words text-sm text-muted">{error}</p>
      <div className="mt-6 flex justify-center gap-2">
        <Button variant="primary" onClick={() => void refresh()}>
          <RefreshCw size={15} /> Повторить
        </Button>
        <Button variant="ghost" onClick={() => void signOut()}>
          <LogOut size={15} /> Выйти
        </Button>
      </div>
    </Frame>
  );
}
