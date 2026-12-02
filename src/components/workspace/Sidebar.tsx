import { Link, useLocation } from "@tanstack/react-router";
import { BrandMark } from "@/components/BrandMark";
import { DraftList } from "@/components/workspace/DraftList";
import { ChatThreadList } from "@/components/workspace/ChatThreadList";
import { useAuth } from "@/lib/auth";
import { useTheme } from "@/lib/theme";
import { useEffect, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { fetchUserWorkspaces, type Workspace } from "@/lib/workspace-access";
import { useWorkspace } from "@/lib/workspace-context";
import { useCredits } from "@/hooks/useCredits";
import { PLAN_LABELS } from "@/lib/plans";
import { ConfirmDialog } from "@/components/ConfirmDialog";
import { NotificationBell } from "@/components/NotificationBell";
import { useNotifications } from "@/lib/notifications-context";
import { Avatar, AvatarImage, AvatarFallback } from "@/components/ui/avatar";
import {
  DropdownMenu,
  DropdownMenuTrigger,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
} from "@/components/ui/dropdown-menu";
import {
  PanelLeftClose,
  PanelLeftOpen,
  LayoutGrid,
  FileText,
  Settings as SettingsIcon,
  Sun,
  Moon,
  LogOut,
  Building2,
  Check,
  ChevronsUpDown,
  Book,
  CreditCard,
  CalendarClock,
  BarChart3,
  Bell,
} from "lucide-react";

interface SidebarProps {
  collapsed: boolean;
  /** Omit to hide the collapse toggle (e.g. full-width mobile drawer). */
  onToggleCollapse?: () => void;
  /** Called when a draft is selected — lets the mobile drawer close itself. */
  onSelectDraft?: () => void;
}

const SETTINGS_SEARCH = {
  linkedin_connected: undefined,
  linkedin_error: undefined,
  billing: undefined,
};

interface NavLink {
  to: "/app" | "/drafts" | "/schedule" | "/analytics" | "/methodology";
  label: string;
  icon: typeof LayoutGrid;
}

const NAV_LINKS: NavLink[] = [
  { to: "/app", label: "Workspace", icon: LayoutGrid },
  { to: "/drafts", label: "Drafts", icon: FileText },
  { to: "/schedule", label: "Schedule", icon: CalendarClock },
  { to: "/analytics", label: "Analytics", icon: BarChart3 },
  { to: "/methodology", label: "Methodology", icon: Book },
];

export function Sidebar({ collapsed, onToggleCollapse, onSelectDraft }: SidebarProps) {
  const { pathname } = useLocation();
  const { user, signOut } = useAuth();
  const { theme, toggle: toggleTheme } = useTheme();
  const { activeWorkspaceId, setActiveWorkspace } = useWorkspace();
  const { plan, subscriptionCredits, topupCredits, isAdmin } = useCredits();
  const { unreadCount } = useNotifications();

  const metaAvatar =
    (user?.user_metadata?.avatar_url as string | undefined) ||
    (user?.user_metadata?.picture as string | undefined) ||
    null;
  const metaDisplayName =
    (user?.user_metadata?.display_name as string | undefined) ||
    (user?.user_metadata?.full_name as string | undefined) ||
    (user?.user_metadata?.name as string | undefined) ||
    null;

  const [avatarUrl, setAvatarUrl] = useState<string | null>(metaAvatar);
  const [displayName, setDisplayName] = useState<string | null>(metaDisplayName);
  const [workspaces, setWorkspaces] = useState<Workspace[]>([]);
  const [confirmSignOut, setConfirmSignOut] = useState(false);

  useEffect(() => {
    if (!user) {
      setAvatarUrl(null);
      setDisplayName(null);
      return;
    }

    const fallbackAvatar =
      (user.user_metadata?.avatar_url as string | undefined) ||
      (user.user_metadata?.picture as string | undefined) ||
      null;
    const fallbackName =
      (user.user_metadata?.display_name as string | undefined) ||
      (user.user_metadata?.full_name as string | undefined) ||
      (user.user_metadata?.name as string | undefined) ||
      null;

    let cancelled = false;
    supabase
      .from("profiles")
      .select("avatar_url, display_name")
      .eq("user_id", user.id)
      .maybeSingle()
      .then(({ data }) => {
        if (cancelled) return;
        setAvatarUrl(data?.avatar_url ?? fallbackAvatar);
        setDisplayName(data?.display_name ?? fallbackName);
      });
    return () => {
      cancelled = true;
    };
  }, [user]);

  useEffect(() => {
    if (!user) return;
    let cancelled = false;
    void fetchUserWorkspaces(user.id).then((list) => {
      if (cancelled) return;
      setWorkspaces(list);
      // Auto-select first workspace if none is active
      if (list.length > 0 && !activeWorkspaceId) {
        setActiveWorkspace(list[0]);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [user]);

  const activeAvatar = avatarUrl || metaAvatar;
  const activeDisplayName = displayName || metaDisplayName;

  const initials = (activeDisplayName || user?.email || "?")
    .split(/[\s@.]+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((s) => s[0]?.toUpperCase())
    .join("");

  return (
    <aside
      className={`${
        collapsed ? "w-16" : "w-60"
      } h-full shrink-0 min-w-0 overflow-hidden bg-sidebar text-ink border-r border-border flex flex-col`}
    >
      {/* Header: brand + collapse toggle. Collapsed, the whole header is the
          expand button — the 64px rail cannot fit the brand, bell and toggle
          side by side (the overflow used to sit under the canvas and swallow
          the click). */}
      {collapsed ? (
        <header className="h-12 shrink-0 border-b border-border flex items-center justify-center px-1">
          <button
            type="button"
            onClick={onToggleCollapse}
            disabled={!onToggleCollapse}
            title="Expand sidebar"
            aria-label="Expand sidebar"
            className="w-full h-8 inline-flex items-center justify-center gap-1 rounded-md text-muted-foreground hover:text-ink hover:bg-subtle transition-colors disabled:cursor-default"
          >
            <BrandMark size={18} />
            <PanelLeftOpen className="size-3.5" />
          </button>
        </header>
      ) : (
        <header className="h-12 shrink-0 border-b border-border flex items-center gap-1.5 px-2.5 justify-between">
          <Link to="/app" title="Syncd" className="flex items-center gap-2 min-w-0 shrink-0">
            <BrandMark size={18} />
            <span className="font-semibold tracking-tight text-[14px] text-ink truncate">
              Syncd
            </span>
          </Link>
          <div className="flex items-center gap-0.5 shrink-0 ml-auto">
            <NotificationBell />
            {onToggleCollapse && (
              <button
                type="button"
                onClick={onToggleCollapse}
                title="Collapse sidebar"
                aria-label="Collapse sidebar"
                className="size-7 inline-flex items-center justify-center rounded-md text-muted-foreground hover:text-ink hover:bg-subtle transition-colors shrink-0"
              >
                <PanelLeftClose className="size-4" />
              </button>
            )}
          </div>
        </header>
      )}

      {/* Nav links */}
      <nav
        className={`shrink-0 flex flex-col gap-0.5 py-1.5 ${collapsed ? "items-center px-1" : "px-2"}`}
      >
        {!collapsed && (
          <span className="text-[10px] font-mono font-semibold text-muted-foreground uppercase tracking-[0.12em] px-2">
            Workspace
          </span>
        )}
        {NAV_LINKS.map((l) => {
          const active = pathname === l.to;
          const Icon = l.icon;
          if (collapsed) {
            return (
              <Link
                key={l.to}
                to={l.to}
                title={l.label}
                aria-label={l.label}
                className={`size-9 inline-flex items-center justify-center rounded-lg transition-colors ${
                  active
                    ? "bg-accent-cyan/10 text-white"
                    : "text-muted-foreground hover:text-ink hover:bg-subtle"
                }`}
              >
                <Icon className="size-4" />
              </Link>
            );
          }
          return (
            <Link
              key={l.to}
              to={l.to}
              className={`w-full flex items-center gap-2.5 px-2 py-1.5 rounded-lg transition-colors ${
                active
                  ? "bg-accent-cyan/10 text-ink"
                  : "text-muted-foreground hover:bg-subtle/60 hover:text-ink"
              }`}
            >
              <Icon
                className={`size-4 shrink-0 ${active ? "text-accent-cyan" : "text-muted-foreground"}`}
              />
              <span className="flex-1 text-left text-[13px] font-medium truncate">{l.label}</span>
              {active && (
                <span className="size-1.5 rounded-full bg-accent-cyan shrink-0" aria-hidden />
              )}
            </Link>
          );
        })}
      </nav>

      {/* Draft list (scrollable) */}
      <div
        className={`flex-1 min-h-0 overflow-y-auto ${collapsed ? "py-1 px-1.5" : "py-3 px-2 border-t border-border"}`}
      >
        <DraftList collapsed={collapsed} onSelect={onSelectDraft} />
        {!collapsed && (
          <div className="mt-3 pt-3 border-t border-border">
            <ChatThreadList onSelect={onSelectDraft} />
          </div>
        )}
      </div>

      {/* Footer: user profile card → popup menu */}
      <footer className={`shrink-0 border-t border-border py-1.5 ${collapsed ? "px-1" : "px-2"}`}>
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            {collapsed ? (
              <button
                type="button"
                title={activeDisplayName || user?.email || "Account"}
                aria-label="Account menu"
                className="w-full h-9 flex items-center justify-center rounded-lg hover:bg-subtle transition-colors outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                <Avatar className="size-6 border border-border shrink-0">
                  {activeAvatar && (
                    <AvatarImage
                      src={activeAvatar}
                      alt={activeDisplayName ?? "Profile"}
                      loading="lazy"
                    />
                  )}
                  <AvatarFallback className="text-[9px] font-semibold bg-ink/10 text-ink">
                    {initials || "U"}
                  </AvatarFallback>
                </Avatar>
              </button>
            ) : (
              <button
                type="button"
                aria-label="Account menu"
                className="w-full flex items-center gap-2 px-2 py-1.5 rounded-lg hover:bg-subtle transition-colors outline-none focus-visible:ring-2 focus-visible:ring-ring group"
              >
                <Avatar className="size-6 border border-border shrink-0">
                  {activeAvatar && (
                    <AvatarImage
                      src={activeAvatar}
                      alt={activeDisplayName ?? "Profile"}
                      loading="lazy"
                    />
                  )}
                  <AvatarFallback className="text-[9px] font-semibold bg-ink/10 text-ink">
                    {initials || "U"}
                  </AvatarFallback>
                </Avatar>
                <div className="flex flex-col min-w-0 flex-1 text-left">
                  <span className="text-[12px] font-semibold text-ink truncate leading-tight">
                    {activeDisplayName || "Account"}
                  </span>
                  <span className="text-[10px] text-muted-foreground truncate leading-tight">
                    {user?.email}
                  </span>
                </div>
                <ChevronsUpDown className="size-3.5 text-muted-foreground shrink-0 opacity-60 group-hover:opacity-100 transition-opacity" />
              </button>
            )}
          </DropdownMenuTrigger>

          <DropdownMenuContent
            align={collapsed ? "end" : "start"}
            side="top"
            sideOffset={6}
            className="w-56"
          >
            {/* Identity header */}
            <DropdownMenuLabel className="font-normal pb-2">
              <div className="flex items-center gap-2.5">
                <Avatar className="size-8 border border-border shrink-0">
                  {activeAvatar && (
                    <AvatarImage
                      src={activeAvatar}
                      alt={activeDisplayName ?? "Profile"}
                      loading="lazy"
                    />
                  )}
                  <AvatarFallback className="text-[11px] font-semibold bg-ink/10 text-ink">
                    {initials || "U"}
                  </AvatarFallback>
                </Avatar>
                <div className="flex flex-col min-w-0">
                  <span className="text-[13px] font-semibold text-ink truncate">
                    {activeDisplayName || "Account"}
                  </span>
                  <span className="text-[11px] text-muted-foreground truncate">{user?.email}</span>
                </div>
              </div>
            </DropdownMenuLabel>

            <DropdownMenuSeparator />

            {/* Workspace switcher section */}
            <DropdownMenuLabel className="text-[10px] font-mono uppercase tracking-widest text-muted-foreground font-normal py-1">
              Workspaces
            </DropdownMenuLabel>

            {workspaces.length === 0 ? (
              <div className="px-2 py-1 text-[12px] text-muted-foreground italic">
                No workspaces yet.
              </div>
            ) : (
              workspaces.map((ws) => (
                <DropdownMenuItem
                  key={ws.id}
                  onClick={() => setActiveWorkspace(ws)}
                  className="flex items-center gap-2 cursor-pointer"
                >
                  <Building2 className="size-3.5 text-muted-foreground shrink-0" />
                  <span className="flex-1 truncate text-[13px]">{ws.name}</span>
                  {ws.id === activeWorkspaceId && <Check className="size-3.5 text-ink shrink-0" />}
                </DropdownMenuItem>
              ))
            )}

            <DropdownMenuItem asChild>
              <Link
                to="/settings"
                search={SETTINGS_SEARCH}
                className="text-[12px] text-muted-foreground cursor-pointer"
              >
                Manage workspaces →
              </Link>
            </DropdownMenuItem>

            <DropdownMenuSeparator />

            {/* Settings */}
            <DropdownMenuItem asChild>
              <Link
                to="/settings"
                search={SETTINGS_SEARCH}
                className="cursor-pointer flex items-center gap-2"
              >
                <SettingsIcon className="size-4" />
                Settings
              </Link>
            </DropdownMenuItem>

            {/* Notifications */}
            <DropdownMenuItem asChild>
              <Link to="/notifications" className="cursor-pointer flex items-center gap-2">
                <Bell className="size-4" />
                <span className="flex-1">Notifications</span>
                {unreadCount > 0 && (
                  <span className="inline-flex h-4 min-w-4 items-center justify-center rounded-full bg-ink px-1 text-[10px] font-semibold text-surface">
                    {unreadCount > 99 ? "99+" : unreadCount}
                  </span>
                )}
              </Link>
            </DropdownMenuItem>

            <DropdownMenuSeparator />

            {/* Billing */}
            <DropdownMenuLabel className="text-[10px] font-mono uppercase tracking-widest text-muted-foreground font-normal py-1">
              Billing
            </DropdownMenuLabel>

            <div className="px-2 py-1.5 text-[12px] text-muted-foreground leading-relaxed">
              <span className="font-medium text-ink">{PLAN_LABELS[plan]} plan</span>
              {" · "}
              {isAdmin ? "Unlimited" : `${subscriptionCredits + topupCredits} credits left`}
            </div>

            <DropdownMenuItem asChild>
              <Link to="/pricing" className="cursor-pointer flex items-center gap-2">
                <CreditCard className="size-4" />
                {plan === "trial" ? "Upgrade plan" : "Manage billing"}
              </Link>
            </DropdownMenuItem>

            {/* Theme toggle */}
            <DropdownMenuItem
              onSelect={(e) => {
                e.preventDefault();
                toggleTheme();
              }}
              className="cursor-pointer"
            >
              {theme === "dark" ? <Sun className="size-4" /> : <Moon className="size-4" />}
              {theme === "dark" ? "Light mode" : "Dark mode"}
            </DropdownMenuItem>

            <DropdownMenuSeparator />

            {/* Sign out */}
            <DropdownMenuItem
              onClick={(e) => {
                e.preventDefault();
                setConfirmSignOut(true);
              }}
              className="cursor-pointer text-destructive focus:text-destructive"
            >
              <LogOut className="size-4" />
              Sign out
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </footer>

      <ConfirmDialog
        open={confirmSignOut}
        onOpenChange={setConfirmSignOut}
        title="Sign out?"
        description="You'll need to sign in again to access your workspace, drafts, and settings."
        confirmText="Sign out"
        onConfirm={() => {
          setConfirmSignOut(false);
          void signOut();
        }}
      />
    </aside>
  );
}
