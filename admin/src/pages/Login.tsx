import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { Eye, EyeOff } from "lucide-react";
import { useAuth } from "../lib/auth";
import { api, errorText } from "../api/client";

/** given: karekodla gelen şifre kodu (App.tsx > /kod/…); kişi yalnızca yeni şifresini yazar. */
export function Login({ given }: { given?: string }) {
  const { login, logout } = useAuth();
  const nav = useNavigate();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [remember, setRemember] = useState(true);
  const [error, setError] = useState("");
  const [mode, setMode] = useState<"login" | "forgot" | "code">(given ? "code" : "login");
  const [code, setCode] = useState(given ?? "");
  const [busy, setBusy] = useState(false);
  const [show, setShow] = useState(false);
  const eye = <button type="button" className="icon-btn absolute right-0 top-0 opacity-60 hover:opacity-100" onClick={() => setShow(!show)} aria-label={show ? "Şifreyi gizle" : "Şifreyi göster"}>{show ? <EyeOff size={20} /> : <Eye size={20} />}</button>;

  const submit = async (e: React.FormEvent) => {
    e.preventDefault(); setBusy(true); setError("");
    try {
      if (mode === "login") await login(email, password, remember);
      else {
        const { email: mine } = await api.setPassword(code.trim(), password);
        if (mine) {
          if (given) logout(); // bu telefonda başkasının oturumu açık olabilir
          await login(mine, password, true);
          if (given) nav("/", { replace: true });
          return;
        }
        setMode("login"); setPassword(""); setError("Şifre kaydedildi. Şimdi giriş yapabilirsiniz.");
      }
    } catch (err) { setError(errorText(err)); }
    finally { setBusy(false); }
  };

  return (
    <div className="flex h-full flex-col overflow-auto bg-espresso p-4 md:p-6">
      <img src="./logo.webp" alt="Coffee The Muse" className="mx-auto mb-4 mt-auto h-[min(10.5rem,18vh)] w-auto shrink-0 [@media(max-height:767px)]:h-[16vh]" />
      <form onSubmit={submit} className="mx-auto mb-auto w-full max-w-md shrink-0 space-y-4 rounded-3xl bg-cream p-6 text-espresso md:p-8">
        <h1 className="text-3xl">The Muse <span className="italic text-caramel">Yönetim</span></h1>
        {mode === "forgot" ? (
          <p className="rounded-xl bg-caramel/20 p-4">Şifrenizi sıfırlamak için yöneticinize söyleyin. Size bir <b>kod</b> verecek; aşağıdaki "Kodum var" ile yeni şifre belirleyebilirsiniz.</p>
        ) : mode === "code" ? (
          <>
            {given ? <p>Kendinize bir şifre belirleyin. Sonraki girişlerde e-postanızla birlikte bunu yazacaksınız.</p> : <label className="block"><span className="label">Yöneticinin verdiği kod</span><input className="field" autoComplete="off" value={code} onChange={(e) => setCode(e.target.value)} required /></label>}
            <label className="block"><span className="label">Yeni şifre (en az 10 karakter)</span><span className="relative block"><input className="field !pr-12" autoComplete="new-password" type={show ? "text" : "password"} value={password} onChange={(e) => setPassword(e.target.value)} required minLength={10} />{eye}</span></label>
          </>
        ) : (
          <>
            <label className="block"><span className="label">E-posta</span><input className="field" type="email" autoComplete="username" autoFocus value={email} onChange={(e) => setEmail(e.target.value)} required /></label>
            <label className="block"><span className="label">Şifre</span><span className="relative block"><input className="field !pr-12" autoComplete="current-password" type={show ? "text" : "password"} value={password} onChange={(e) => setPassword(e.target.value)} required />{eye}</span></label>
            <label className="flex min-h-[48px] items-center gap-4"><input type="checkbox" className="h-6 w-6 accent-[#C08552]" checked={remember} onChange={(e) => setRemember(e.target.checked)} /> Beni hatırla</label>
          </>
        )}
        {error && <p className="text-red-700">{error}</p>}
        {mode !== "forgot" && <button className="btn-primary w-full" disabled={busy}>{busy ? "Bekleyin…" : mode === "login" ? "Giriş yap" : "Şifreyi kaydet"}</button>}
        <div className="!mt-0 flex justify-between text-sm underline">
          <button type="button" className={`min-h-[48px] ${given ? "invisible" : ""}`} onClick={() => setMode(mode === "forgot" ? "login" : "forgot")}>{mode === "forgot" ? "Girişe dön" : "Şifremi unuttum"}</button>
          {mode === "code" ? <button type="button" className="min-h-[48px]" onClick={() => { if (given) return nav("/", { replace: true }); setMode("login"); setError(""); }}>Girişe dön</button> : <button type="button" className="min-h-[48px]" onClick={() => { setMode("code"); setPassword(""); setError(""); }}>Kodum var</button>}
        </div>
        <p className="!mt-0 text-sm opacity-70">Giriş yapınca bu cihazın teknik bilgileri (model, sistem sürümü, bellek, IP adresi gibi) işletmenin sistem yöneticisine iletilir.</p>
      </form>
    </div>
  );
}
