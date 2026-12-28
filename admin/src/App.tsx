import { Navigate, Route, Routes, useLocation } from "react-router-dom";
import { Loader2 } from "lucide-react";
import { useAuth } from "./lib/auth";
import { TitleBar } from "./components/TitleBar";
import { Dialogs } from "./lib/dialog";
import { UpdateBar } from "./lib/update";
import { Layout } from "./components/Layout";
import { NotificationsProvider } from "./lib/notifications";
import { Login } from "./pages/Login";
import { Dashboard } from "./pages/Dashboard";
import { MenuPage } from "./pages/MenuPage";
import { QrPage } from "./pages/QrPage";
import { HomePage } from "./pages/HomePage";
import { GalleryPage } from "./pages/GalleryPage";
import { AnnouncementsPage } from "./pages/AnnouncementsPage";
import { BusinessPage } from "./pages/BusinessPage";
import { SettingsPage } from "./pages/SettingsPage";
import { UsersPage } from "./pages/UsersPage";
import { BackupsPage } from "./pages/BackupsPage";
import { DevicesPage } from "./pages/DevicesPage";
import { AuditPage } from "./pages/AuditPage";
import { StockPage } from "./pages/StockPage";
import { ReviewsPage } from "./pages/ReviewsPage";
import { MessagesPage } from "./pages/MessagesPage";
import { GoogleMenuPage } from "./pages/GoogleMenuPage";
import { FacebookPage } from "./pages/FacebookPage";
import { FacebookChatsPage } from "./pages/FacebookChatsPage";
import { TrashPage } from "./pages/TrashPage";
import { PosPage } from "./pages/PosPage";
import { KitchenPage } from "./pages/KitchenPage";
import { PosProductsPage } from "./pages/PosProductsPage";
import { PosReportPage } from "./pages/PosReportPage";
import { PosCustomersPage } from "./pages/PosCustomersPage";

export function App() {
  return (
    <div className="app flex flex-col overflow-hidden">
      <TitleBar />
      <UpdateBar />
      <div className="min-h-0 flex-1"><Screens /></div>
      <Dialogs />
    </div>
  );
}

function Screens() {
  const { user, loading, waiting } = useAuth();
  const code = useLocation().pathname.match(/^\/kod\/(.+)$/)?.[1]; // karekodla ya da bağlantıyla gelen şifre kodu
  if (code) return <Login key={code} given={code} />;
  if (waiting) return <div role="status" className="flex h-full flex-col items-center justify-center gap-3 p-10 text-center"><Loader2 size={36} className="animate-spin text-caramel" aria-hidden="true" /><p className="text-2xl font-semibold">Sunucuya bağlanılıyor…</p><p className="opacity-80">İnternet gelince uygulama kendiliğinden açılır, yeniden giriş gerekmez.</p></div>;
  if (loading) return <div className="p-10">Yükleniyor…</div>;
  if (!user) return <Login />;
  const admin = user.role === "admin";
  if (user.role === "waiter" || user.role === "kitchen") return (
    <Routes>
      <Route element={<NotificationsProvider><Layout /></NotificationsProvider>}>
        {user.role === "waiter" ? <Route path="masalar" element={<PosPage />} /> : <Route path="mutfak" element={<KitchenPage />} />}
        <Route path="*" element={<Navigate to={user.role === "waiter" ? "/masalar" : "/mutfak"} replace />} />
      </Route>
    </Routes>
  );
  return (
    <Routes>
      <Route element={<NotificationsProvider><Layout /></NotificationsProvider>}>
        <Route index element={<Dashboard />} />
        <Route path="masalar" element={<PosPage />} />
        <Route path="mutfak" element={<KitchenPage />} />
        <Route path="kasa-urunleri" element={<PosProductsPage />} />
        {admin && <Route path="rapor" element={<PosReportPage />} />}
        {admin && <Route path="musteriler" element={<PosCustomersPage />} />}
        <Route path="stok" element={<StockPage />} />
        <Route path="yorumlar" element={<ReviewsPage />} />
        <Route path="mesajlar" element={<MessagesPage />} />
        <Route path="facebook-mesajlari" element={<FacebookChatsPage />} />
        <Route path="google-menu" element={<GoogleMenuPage />} />
        {admin && <Route path="facebook" element={<FacebookPage />} />}
        <Route path="menu" element={<MenuPage />} />
        <Route path="qr" element={<QrPage />} />
        <Route path="anasayfa" element={<HomePage />} />
        <Route path="galeri" element={<GalleryPage />} />
        <Route path="duyurular" element={<AnnouncementsPage />} />
        {/* İçeriği sayfa değişince kapanmasın diye Layout.tsx içindedir */}
        <Route path="youtube" element={null} />
        <Route path="cop" element={<TrashPage />} />
        {admin && <Route path="isletme" element={<BusinessPage />} />}
        {admin && <Route path="ayarlar" element={<SettingsPage />} />}
        {user.devices && <Route path="cihazlar" element={<DevicesPage />} />}
        {admin && <Route path="kullanicilar" element={<UsersPage />} />}
        {admin && <Route path="yedekler" element={<BackupsPage />} />}
        {admin && <Route path="gecmis" element={<AuditPage />} />}
        <Route path="*" element={<Navigate to="/" />} />
      </Route>
    </Routes>
  );
}
