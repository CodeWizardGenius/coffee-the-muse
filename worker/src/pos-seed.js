/* Kasa ilk açıldığında bir kez yüklenen masa ve ürün listesi.
   Kaynak: kafenin SuitablePOS hesabı, 2026-12-25. Fiyatlar TL. Sonraki değişiklikler uygulamadaki "Kasa Ürünleri" ekranından yapılır. */
export const SEED_TABLES = [
  ["Bahçe", ["Bahçe 1", "Bahçe 2", "Bahçe 3", "Bahçe 4", "Bahçe 5"]],
  ["Salon", ["Bar 1", "Bar 2", "Cam 1", "Cam 2", "Cam 3", "Cam 4", "Orta 1", "Orta 2", "Orta 3", "Sağ 1", "Sağ 2", "Sol 1", "Sol 2", "Sol 3"]],
  ["Paket", ["Paket Servis"]]
];

export const SEED_PRODUCTS = {
  "Kahveler": { "Türk Kahvesi": 50, "Türk Kahvesi Duble": 100, "Sütlü Türk Kahvesi": 90, "Menengiç Kahvesi": 70, "Sütlü Menengiç": 90, "Espresso": 70, "Espresso Shot": 70, "Duble Espresso": 100, "Americano": 70, "Filtre Kahve": 120, "Sütlü Filtre Kahve": 140, "Latte": 90, "Aromalı Latte": 120, "Cappuccino": 100, "Flat White": 90, "Mocha": 120, "White Chocolate Mocha": 120, "Karamel Macchiato": 120, "Sade Granül Kahve": 80, "Sütlü Granül Kahve": 100, "Ekstra Shot Uzun Çekim": 30, "Ekstra Aroma": 20 },
  "Sıcak İçecekler": { "Çay": 25, "Fincan Çay": 50, "Kış Çayı": 120, "Ihlamur": 120, "Salep": 100, "Sıcak Çikolata": 90, "Yaban Mersini Oralet": 30, "Elma Oralet": 30, "Muz Oralet": 30, "Kuşburnu Oralet": 30, "Kivi Oralet": 30, "Vişne Oralet": 30, "Portakal Oralet": 30 },
  "Soğuk Kahveler": { "Ice Americano": 120, "Ice Latte": 140, "Ice Aromalı Latte": 150, "Ice Cappuccino": 140, "Ice Flat White": 140, "Ice Mocha": 140, "Ice Macchiato": 140, "Ice Karamel Macchiato": 150, "Ekstra Shot": 20, "Ekstra Şurup": 20 },
  "Soğuk İçecekler": { "Su": 30, "Erikli Su": 50, "Sade Soda": 50, "Limonlu Soda": 70, "Narlı Soda": 70, "Yeşil Elma Soda": 70, "Mandalina Soda": 70, "Karpuz-Çilek Soda": 70, "Karadut ve Frenkli Soda": 70, "Cool Lime Soda": 70, "Orman Meyveli Soda": 70, "Kivi-Limon Soda": 70, "Mango ve Ananas Soda": 70, "Churchill": 100, "Limonata": 100, "El Yapımı Limonata": 130, "Lipton Mango": 80, "Lipton Şeftali": 80, "Lipton Karpuz Nane": 80, "Yedigün": 80, "Sprite": 70, "Kola": 70, "Şişe Kola": 70, "Pepsi Zero": 80, "Vişne Meyve Suyu": 70, "Ayran": 30, "Ayran Büyük": 60, "Enerji İçeceği": 120, "Burn": 100 },
  "Kokteyller": { "Strawberry Cool": 180, "Frozen": 220, "Cool Lime": 180, "Blue Sky": 230, "Mojito": 170, "Karpuz Breeze": 180, "Fresh Mocktail": 180, "Rainbow": 230, "Milkshake": 190, "Blue Lady": 160 },
  "Tatlılar": { "Tiramisu Tondo": 230, "Limonlu Cheesecake": 220, "Lotus Bisküvili Cheesecake": 240, "San Sebastian Cheesecake": 280, "Orman Meyveli Cheesecake": 250, "Yaban Mersinli Cheesecake": 230, "Magnolya": 170, "Supangle": 180, "Lotus Crown": 370, "Ruby Crown": 380, "Devil's Pasta": 280, "Profiterol Mono Siyah": 260, "Red Loves Cup": 300, "Vişneli Kubbe": 230, "Muzlu Kubbe": 220, "Dubai Çikolata Pasta": 350, "Misk Rulo": 230, "Snickers Mono": 300, "Tartolet (3 adet)": 100, "Bardak Waffle": 150, "Waffle": 250, "Kırmızı Kadife Pasta": 240, "Orman Meyveli Pasta": 260, "Mozaik Pasta": 200, "Belçika Çikolatalı Pasta": 300, "BenimO Fıstıklı": 270 },
  "Kahvaltı": { "Klasik Standart Tabak": 300, "Lüx Tabak": 380, "Serpme Kahvaltı (kişi başı)": 550, "Menemen": 150, "Omlet": 90, "Kaşarlı Omlet": 150, "Sahanda Yumurta": 90, "Sucuklu Yumurta": 180, "Kıymalı Yumurta": 180 },
  "Tost": { "Yarım Ekmek Karışık Tost": 200 },
  "Burger": { "Hamburger": 320, "Cheeseburger": 340, "Çıtır Burger": 300, "Chicken Burger": 280, "Steak Burger": 350 },
  "Aperatifler": { "Patates": 150, "Soğan Halkası": 80, "Nugget": 220, "Tenders": 240, "Tavuk Fileto": 250, "Çıtır Tavuk": 240, "Tavuk Kroket": 240, "Sosisli": 200, "Combo Sepeti": 350 },
  "Pizzalar": { "Margarita Pizza": 420, "Peynirli Pizza": 400, "Mantarlı Pizza": 470, "Vejetaryen Pizza": 450, "Füme Pizza": 450, "Karışık Pizza": 500, "Sucuklu Pizza": 550 },
  "Menüler": { "Chicken Burger + Patates + Kutu İçecek": 400, "Çıtır Burger + Patates + Kutu İçecek": 420, "Cheeseburger + Patates + Kutu İçecek": 460, "Steak Burger + Patates + Kutu İçecek": 470, "Peynirli Pizza + Patates + Kutu İçecek": 520, "Margarita Pizza + Patates + Kutu İçecek": 540, "Mantarlı Pizza + Patates + Kutu İçecek": 590, "Karışık Pizza + Patates + Kutu İçecek": 620, "Sucuklu Pizza + Patates + Kutu İçecek": 670 },
  "Makarnalar": { "Noodle": 100, "Napoliten Soslu Makarna": 170, "Penne Arabiata": 170, "Köri Soslu Makarna": 170, "Pesto Soslu Fusilli": 190, "Spaghetti Bolognese": 250, "Ton Balıklı Spaghetti": 270 },
  "Et ve Tavuk": { "Klasik Köfte": 300, "Kaşarlı Köfte": 350, "Köfte Ekmek": 250, "Steak Et Köfte": 370, "Tavuk Sote": 270, "Kekikli Tavuk": 280, "Köri Soslu Tavuk": 280, "Soya Soslu Tavuk": 280, "Izgara Tavuk": 300, "Mantar Soslu Tavuk": 320, "Et Sote": 370, "Dana Bonfile": 900, "Kuzu Külbastı": 1000 }
};
