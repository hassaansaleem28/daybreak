import SwitchButton from '../vendor/kokonut/switch-button';

/** One saved theme for the landing page and the dashboard. /theme.js applies it before first paint. */
export function ThemeSwitch({ className }: { className?: string }) {
  return <SwitchButton data-theme-switch showLabel={false} className={className}
    onThemeChange={theme => { try { localStorage.setItem('daybreak-theme', theme); } catch { /* Private windows keep the default. */ } }} />;
}
