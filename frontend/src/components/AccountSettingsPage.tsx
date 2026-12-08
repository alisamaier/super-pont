import { Settings } from "lucide-react";
import type { AuthUser } from "../api/auth";
import { ProfileSettings } from "./ProfileSettings";
import { PasswordSettings } from "./PasswordSettings";
import { PredictionSettings } from "./PredictionSettings";

export function AccountSettingsPage({ user, onProfileSaved, onPasswordChanged }: {
  user: AuthUser;
  onProfileSaved: (user: AuthUser) => void;
  onPasswordChanged: () => void;
}) {
  return (
    <main className="main-container account-settings-page" id="account-settings">
      <header className="settings-heading"><Settings size={28} aria-hidden="true" /><h1>Setările contului</h1></header>
      <ProfileSettings user={user} onSaved={onProfileSaved} />
      {user.remembered ? <section className="auth-card settings-card" aria-labelledby="password-settings-title">
        <h2 id="password-settings-title">Schimbă parola</h2>
        <p>Ai fost conectat prin „Ține-mă minte”. Pentru schimbarea parolei, autentifică-te din nou cu parola.</p>
        <a className="text-button" href="/login?next=%2Fsetari-cont">Autentifică-te din nou cu parola</a>
      </section> : <PasswordSettings onChanged={onPasswordChanged} />}
      <PredictionSettings userId={user.id} />
    </main>
  );
}
