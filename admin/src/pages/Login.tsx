import { useState } from "react";
import { Eye, EyeOff } from "lucide-react";
import { useAuth } from "../lib/auth";
import { api, errorText } from "../api/client";

export function Login() {
  const { login } = useAuth();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [remember, setRemember] = useState(true);
  const [error, setError] = useState("");
  const [mode, setMode] = useState<"login" | "forgot" | "code">("login");
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [show, setShow] = useState(false);
  const eye = <button type="button" className="absolute right-1 top-1 flex h-10 w-10 items-center justify-center rounded-lg opacity-60 hover:opacity-100" onClick={() => setShow(!show)} aria-label={show ? "Şifreyi gizle" : "Şifreyi göster"}>{show ? <EyeOff size={20} /> : <Eye size={20} />}</button>;

  const submit = async (e: React.FormEvent) => {
    e.preventDefault(); setBusy(true); setError("");
    try {
      if (mode === "login") await login(email, password, remember);
      else { await api.setPassword(code.trim(), password); setMode("login"); setPassword(""); setError("Şifre kaydedildi. Şimdi giriş yapabilirsiniz."); }
    } catch (err) { setError(errorText(err)); }
    finally { setBusy(false); }
  };

  return (
    <div className="flex h-full overflow-auto bg-espresso p-6">
      <form onSubmit={submit} className="m-auto w-full max-w-md space-y-4 rounded-3xl bg-cream p-8 text-espresso">
        <img src="./favicon.svg" alt="" className="h-20 w-20" />
        <h1 className="text-3xl">The Muse <span className="italic text-caramel">Yönetim</span></h1>
        {mode === "forgot" ? (
          <p className="rounded-xl bg-caramel/20 p-4">Şifrenizi sıfırlamak için yöneticinize söyleyin. Size bir <b>kod</b> verecek; aşağıdaki "Kodum var" ile yeni şifre belirleyebilirsiniz.</p>
        ) : mode === "code" ? (
          <>
            <label className="block"><span className="label">Yöneticinin verdiği kod</span><input className="field" value={code} onChange={(e) => setCode(e.target.value)} required /></label>
            <label className="block"><span className="label">Yeni şifre (en az 10 karakter)</span><span className="relative block"><input className="field !pr-12" type={show ? "text" : "password"} value={password} onChange={(e) => setPassword(e.target.value)} required minLength={10} />{eye}</span></label>
          </>
        ) : (
          <>
            <label className="block"><span className="label">E-posta</span><input className="field" type="email" autoFocus value={email} onChange={(e) => setEmail(e.target.value)} required /></label>
            <label className="block"><span className="label">Şifre</span><span className="relative block"><input className="field !pr-12" type={show ? "text" : "password"} value={password} onChange={(e) => setPassword(e.target.value)} required />{eye}</span></label>
            <label className="flex min-h-[48px] items-center gap-3"><input type="checkbox" className="h-6 w-6 accent-[#C08552]" checked={remember} onChange={(e) => setRemember(e.target.checked)} /> Beni hatırla</label>
          </>
        )}
        {error && <p className="text-red-700">{error}</p>}
        {mode !== "forgot" && <button className="btn-primary w-full" disabled={busy}>{busy ? "Bekleyin…" : mode === "login" ? "Giriş yap" : "Şifreyi kaydet"}</button>}
        <div className="flex justify-between text-sm underline">
          <button type="button" onClick={() => setMode(mode === "forgot" ? "login" : "forgot")}>{mode === "forgot" ? "Girişe dön" : "Şifremi unuttum"}</button>
          {mode === "code" ? <button type="button" onClick={() => { setMode("login"); setError(""); }}>Girişe dön</button> : <button type="button" onClick={() => { setMode("code"); setPassword(""); setError(""); }}>Kodum var</button>}
        </div>
      </form>
    </div>
  );
}
