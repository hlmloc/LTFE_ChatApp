import { useState } from "react";
import { NavLink, useNavigate } from "react-router-dom";
import { LogOut, MessageSquare } from "lucide-react";
import ThemeToggle from "../ThemeToggle";

import { authSessionManager } from "../../services/AuthSessionManager";
import "./BottomNavigation.css";

type BottomNavigationProps = {
    username?: string | null;
    connected?: boolean;
    onUnavailable?: (page: string) => void;
    onLogoutError?: (message: string) => void;
};

function BottomNavigation({
                              username,
                              connected = false,
                              onLogoutError,
                          }: BottomNavigationProps) {
    const navigate = useNavigate();
    const [loggingOut, setLoggingOut] = useState(false);

    const displayName = username?.trim() || "Người dùng";
    const initials = displayName.slice(0, 2).toUpperCase();

    async function handleLogout() {
        if (loggingOut) return;
        setLoggingOut(true);
        try {
            const confirmed = await authSessionManager.logout();
            if (!confirmed) {
                window.alert("Đã đăng xuất trên thiết bị, nhưng server chưa xác nhận LOGOUT.");
            }
            navigate("/", { replace: true });
        } catch (error) {
            const message = error instanceof Error ? error.message : "Không thể đăng xuất.";
            if (onLogoutError) onLogoutError(message);
            else window.alert(message);
        } finally {
            setLoggingOut(false);
        }
    }

    return (
        <nav className="bottom-navigation" aria-label="Điều hướng chính">
            <div className="bottom-navigation__inner">
                {/* Cụm trên: Avatar tròn + Đoạn chat */}
                <div className="bottom-navigation__group">
                    <div
                        className="bottom-navigation__avatar"
                        title={`${displayName} · ${connected ? "Đã kết nối" : "Mất kết nối"}`}
                        aria-label={`Tài khoản ${displayName}`}
                    >
                        <span>{initials}</span>
                        <span
                            className={`bottom-navigation__status${connected ? " is-online" : ""}`}
                            aria-hidden="true"
                        />
                    </div>

                    <NavLink
                        to="/chats"
                        end
                        title="Đoạn chat"
                        className={({ isActive }) =>
                            "bottom-navigation__item " +
                            (isActive ? "bottom-navigation__item--active" : "")
                        }
                    >
                        <MessageSquare size={22} aria-hidden="true" />
                        <span>Đoạn chat</span>
                    </NavLink>
                </div>

                {/* Cụm dưới: Sáng/Tối & Đăng xuất */}
                <div className="bottom-navigation__group bottom-navigation__group--bottom">
                    <ThemeToggle sidebar />

                    <button
                        type="button"
                        className="bottom-navigation__item bottom-navigation__item--logout"
                        title="Đăng xuất"
                        disabled={loggingOut}
                        onClick={handleLogout}
                    >
                        <LogOut size={22} aria-hidden="true" />
                        <span>{loggingOut ? "Đang thoát" : "Đăng xuất"}</span>
                    </button>
                </div>
            </div>
        </nav>
    );
}

export default BottomNavigation;
