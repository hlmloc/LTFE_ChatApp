import { useSyncExternalStore } from "react";
import { Moon, Sun } from "lucide-react";

const key = "echochat-theme";
const system = window.matchMedia("(prefers-color-scheme: dark)");
let preference: string | null = null;
try { preference = localStorage.getItem(key); } catch { /* Storage may be unavailable. */ }

function currentTheme() {
    return preference === "dark" || preference === "light" ? preference : system.matches ? "dark" : "light";
}

const listeners = new Set<() => void>();
function applyTheme() {
    document.documentElement.dataset.theme = currentTheme();
    listeners.forEach(listener => listener());
}

applyTheme();
system.addEventListener("change", applyTheme);
window.addEventListener("storage", event => {
    if (event.key === key || event.key === null) {
        preference = event.newValue;
        applyTheme();
    }
});

function subscribe(listener: () => void) {
    listeners.add(listener);
    return () => { listeners.delete(listener); };
}

export default function ThemeToggle({ sidebar = false }: { sidebar?: boolean }) {
    const dark = useSyncExternalStore(subscribe, currentTheme) === "dark";
    const label = dark ? "Chuyển sang chế độ sáng" : "Chuyển sang chế độ tối";
    const Icon = dark ? Sun : Moon;

    function toggleTheme() {
        preference = dark ? "light" : "dark";
        try { localStorage.setItem(key, preference); } catch { /* Keep the choice for this page. */ }
        applyTheme();
    }

    return (
        <button
            type="button"
            className={sidebar ? "bottom-navigation__item" : "theme-toggle"}
            aria-label={label}
            title={label}
            onClick={toggleTheme}
        >
            <Icon size={sidebar ? 22 : 20} aria-hidden="true" />
            {sidebar && <span>{dark ? "Sáng" : "Tối"}</span>}
        </button>
    );
}
