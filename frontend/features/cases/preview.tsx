import { createRoot } from "react-dom/client";
import { useRef, useState } from "react";
import "../../styles/foundation.css";
import "../../styles/controls.css";
import "../../styles/platform.css";
import "../../styles/theme-colors.css";
import { PlatformSidebar } from "../../app/PlatformSidebar.js";
import CasesPage from "./CasesPage.js";

// Only loaded by the isolated development server. No account or API data.
function Preview() {
  const projectSlot = useRef<HTMLDivElement>(null);
  const [collapsed, setCollapsed] = useState(false);
  return <div className={`platform-shell ${collapsed ? "is-collapsed" : ""}`} data-view="cases">
    <PlatformSidebar page="cases" collapsed={collapsed} onToggle={() => setCollapsed(!collapsed)}
      permissions={["management:read"]} paths={{}} onDenied={() => location.assign("/management/")} />
    <main className="platform-main">
      <header className="platform-topbar">
        <div className="platform-breadcrumb">Horizon / <strong>测试管理</strong><div className="cases-project-slot" ref={projectSlot} /></div>
        <a className="platform-button" href="/management/#cases">登录管理平台</a>
      </header>
      <CasesPage projects={[]} projectSlot={projectSlot} />
    </main>
  </div>;
}

window.addEventListener("hashchange", () => {
  if (location.hash !== "#cases") location.assign("/management/" + location.hash);
});
document.title = "测试管理 · Horizon 本地预览";
createRoot(document.getElementById("root")!).render(<Preview />);
