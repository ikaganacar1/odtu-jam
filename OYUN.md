# 🍄 Mantar Kapışması — Oyun Özeti

2–10 kişilik, tarayıcıda oynanan çok oyunculu bir oyun. Telefonda **yatay ekranda** oynanmak için tasarlandı, bilgisayarda klavyeyle de oynanabiliyor. Hiç görsel/ses dosyası yok; her şey canvas'a kodla çiziliyor.

## Amaç

Haritada çıkan mantarları toplayıp **kendi kasana** taşı. Kasasında ilk **5 mantarı** biriktiren kazanır (takım modunda takımın ortak kasası, bkz. aşağı). Mantarlar az çıkar; kazanmak için büyük ihtimalle başkalarından çalman gerekecek.

## Modlar

Lobide herkes modu değiştirebilir. **Varsayılan mod Takım.**

| Mod | Nasıl |
| --- | --- |
| ⚔️ **Takım** (varsayılan) | Kırmızı ve Mavi takım, her takımın **ortak bir kasası** var. Lobide takımını seçersin: **Kırmızı**, **Mavi** ya da **Otomatik** (otomatik olanlar az kişili takıma geçer). İki takımda da en az 1 kişi olmalı. Kazanmak için gereken mantar takım büyüklüğüne göre artar: 1'erli takımda 5, 2'şerli 7, 3'erli 9, 5'erli 13. Takım arkadaşına vuramaz, dash ile sersemletemez, kasasından çalamazsın. **Toplam mantar sınırlı:** oyunda aynı anda en fazla `2 × kazanma sayısı − 1` mantar olabilir (yerdekiler, sırtlardakiler ve kasalardakiler dahil): 7 ile kazanılıyorsa en fazla 13 mantar. Hepsi çıktıktan sonra yeni mantar gelmez; kazanmak için rakipten çalmak gerekir. Ekranın üstünde `🍄 9/13` sayacı gösterilir. |
| 🍄 **Herkes tek** | Her oyuncunun kendi kasası var. 2–10 kişi. |

**İzleyici:** Lobide **👁️ İzle**'ye basan oynamaz; hazır olması gerekmez, oyun başlayınca haritanın tamamını izler. Takım butonlarından birine basınca tekrar oyuncu olur.

## Harita

- Harita **daire** şeklinde ve büyük; oyuncu sayısı arttıkça büyür. Kamera seni takip eder.
- Kasalar haritanın kenarına yakın bir çember üzerinde, eşit aralıklarla dizilir. Herkes kendi kasasının üstünde doğar.
- Kendi kasan ekranın dışındaysa, ekranın kenarında kasanı gösteren bir ok çıkar.
- 🌳 **Çalılar:** İçindeyken rakipler seni göremez, ancak sana çok yaklaşırlarsa görürler. Takım arkadaşların seni hep görür. Pusu kurmak için ideal.
- 🟫 **Çamur:** İçinde yarı hızda yürürsün.
- 🎯 **Merkez alan:** Haritanın ortasındaki sarı çember. Buraya daha sık mantar düşer (içinde en fazla 2 mantar bekler). Üstündeki sayaç, bir sonraki mantara kaç saniye kaldığını gösterir.
- 🌧️ **Mantar yağmuru:** Son 30 saniyede her yerde mantarlar 2 kat hızlı çıkar.

## Kurallar

1. Haritada **rastgele zamanlarda, rastgele yerlerde** mantar çıkar. Kasaların dibinde çıkmaz.
2. Sırtında aynı anda **sadece 1 mantar** taşıyabilirsin.
3. Mantarı **kendi kasana** koyunca kasana eklenir.
4. Mantarı **bilerek başkasının kasasına** da koyabilirsin; mantar onun sayısına eklenir.
5. **Başkasının kasasından çalabilirsin** (son konan mantar çalınır). Ama kasanın sahibi (takımda herhangi bir takım üyesi) **kasasının başında duruyorsa o kasa korunur** ve çalınamaz (kasanın üstünde 🛡️ görünür). Sersemlemiş bir savunucu kasayı koruyamaz.
6. **Mantar taşıyan birine 3 kez vurarak** mantarını kapabilirsin (sırtın boşken ve yakınındayken):
   - Her vuruşta kancayla onu **kendine doğru çekersin**.
   - Vurmayı bırakırsan sayaç **her saniye 1 düşer** (2 → 1 → 0).
   - Mantarı kapılan oyuncu **1.5 sn sersemler**; hemen geri kapamaz.
7. **Dash:** Sırtın boşken kısa bir atılma yapabilirsin (2.5 sn bekleme süresi). Mantar taşırken dash atılamaz. Atılırken bir rakibe çarparsan:
   - O **sersemler** (1.3 sn hareket edemez, tuşa basamaz) ve dash yönünde **geri itilir**. Kendi kasasını savunuyorsa çok daha uzağa itilir, kasasının dışına uçar.
   - O mantar taşıyorsa çarpma **1 vuruş sayılır**: mantarı kapmak için 2 kez daha vurman yeter.
8. **Her mantarın bir yan etkisi vardır ve mantarı taşıdığın sürece devam eder.** Bıraktığın, kasaya koyduğun ya da elinden kapıldığı anda biter.
9. Kasasında yeterli mantar olan (veya takımın kasası dolan) anında kazanır, başkası koymuş olsa bile.

### Oyun nasıl biter?

| Durum | Sonuç |
| --- | --- |
| Bir kasa kazanma sayısına ulaştı | O oyuncu / takım kazanır |
| 3 dakika doldu | Kasasında en çok mantar olan kazanır, eşitlikte berabere |
| Diğer herkes oyundan çıktı | Kalan oyuncu / takım kazanır |

## Mantarlar

Etki mantarı sırtına aldığın anda başlar, mantar sırtından ayrıldığı anda biter.

| Mantar | Renk | Etki (taşıdığın sürece) |
| --- | --- | --- |
| **Hızlı** | 🔴 kırmızı | 1.7 kat hızlı koşarsın |
| **Ağır** | 🔵 lacivert | Hızın yarıya düşer |
| **Ters** | 🟣 mor | Kontroller ters döner |
| **Kör** | 🟤 gri | Ekran kararır, sadece etrafındaki küçük bir alanı görürsün |
| **Hayalet** | ⚪ beyaz | Rakipler seni göremez, sadece sırtındaki mantar havada süzülür |
| **Sarhoş** | 🩷 pembe | Yalpalayarak yürürsün |

## Kontroller

| | Telefon | Klavye |
| --- | --- | --- |
| Hareket | Ekranın **sol alt çeyreğine** dokun: joystick dokunduğun yerde açılır ve orada sabit kalır, parmağını sürükleyerek yön verirsin | WASD / ok tuşları |
| Aksiyon | Sağdaki büyük yuvarlak tuş | Boşluk / E |
| Dash | Aksiyon tuşunun altındaki mavi tuş (dolum halkası bekleme süresini gösterir) | Shift / Q |

**Aksiyon tuşu** nerede durduğuna göre değişir ve üstünde ne yapacağı yazar:

- Sırtında mantar varsa: **Koy** (kendi kasan) · **Ona koy** (başkasının kasası) · **Bırak** (yere)
- Sırtın boşsa (bu sırayla): **Al** (yerdeki mantar) · **Vur 1/3, 2/3, 3/3** (yakındaki rakip taşıyıcı; tuş turuncu olur) · **Çal** (korunmayan rakip kasası) · 🛡️ (kasa korunuyor)

### Tam ekran

- **Android:** Oyunda (lobide de) ekrana ilk dokunuşta otomatik tam ekrana geçer ve ekranı yataya kilitler. Tam ekrandan çıkarsan bir sonraki dokunuşta tekrar girer. Tarayıcılar, kullanıcı bir yere dokunmadan tam ekrana izin vermiyor.
- **iPhone:** Safari tam ekranı desteklemiyor. Paylaş → **Ana Ekrana Ekle** ile ekleyip oradan açınca adres çubuğu olmadan tam ekran açılır.

## Ekran ve his

- **Sol üstte skor tablosu:** kasa sayısına göre sıralı; lider 👑 ile gösterilir.
- **Üstte süre.** Mantar yağmurunda kırmızıya döner.
- **Lider ikonu:** En çok mantarı olan oyuncunun/takımın adının ve kasasının yanında 👑. Rakip bir kasa kazanmaya 1 mantar uzaktaysa ekranın kenarında sarı bir 👑 oku onu gösterir.
- **Otomatik emote'lar:** Olaylara göre oyuncuların üstünde ara sıra baloncuk çıkar (her olayda değil, rastgele; bir oyuncuda en fazla 5 saniyede bir): kapan 😈, mantarı kapılan 😡, kasadan çalan 🤭, kasası soyulan 😱, kasaya koyan 😎, hediye veren 🎁, hediye alan 🤨, dash ile çarpan 😤, sersemleyen 😵, yeni lider 👑, mantar yağmurunda herkes 😮, kazananlar 🏆.
- **Vuruş hissiyatı:** ekran sarsıntısı, beyaz parlama, kıvılcım, kanca çizgisi, sersemleyenin başında dönen yıldızlar, dash izi.
- **Hareket:** Karakter tam hıza anında çıkmıyor ve anında durmuyor; ~0.1 sn'lik kısa bir hızlanma/yavaşlama var. Koşarken ve keskin dönerken ayaktan toz çıkar.
- **Uçan mantarlar:** Mantar yerden sırta, sırttan kasaya, kasadan çalana, kurbanın sırtından kapana kavis çizerek uçar. Kasaya düşünce kasa zıplar ve `+1` çıkar; çalınınca `−1`.
- **Kamera:** Gittiğin yöne biraz önden bakar. Kapma ve dash çarpmasında çok kısa, hafif bir yaklaşma olur. Mantar yağmurunda biraz uzaklaşır. Ters ve Sarhoş mantar taşırken kamera önden bakmaz, sadece seni takip eder.
- **Mantar etkilerinin görüntüsü:** Hızlı → arkanda hayalet izler; Ağır → ayak izleri ve her adımda hafif sarsıntı; Ters → ekran kenarında mor dalga; Hayalet → kendini titreşen yarı saydam görürsün.
- **Gerilim:** Mantar taşırken biri sana vuruyorsa ekran kenarı kırmızı nabız gibi atar (2/3'te daha hızlı ve güçlü). Kazanmaya 1 mantar kalan kasanın etrafı sarı parlar. Mantar yağmurunda ekran kenarı kırmızıya döner. Skor tablosunda sayı değişince sayı büyüyüp küçülür, sıralama değişince satırlar kayarak yer değiştirir.
- **Titreşim (Android):** Seni ilgilendiren olaylarda telefon kısa titrer: mantar alma, kasaya koyma, sana vurulması (2/3'te daha güçlü), mantarının kapılması, kasanın soyulması, dash ile çarpma/çarpılma, mantar yağmuru, oyun başlangıcı ve bitişi. iPhone'da Safari titreşimi desteklemediği için olmaz.
- **Büyük anlar:** Oyun başında ekranda büyük bir "BAŞLA!". Kazanınca ağır çekim, kamera kazanan kasaya zoom yapar, konfeti patlar ve "KAZANDIN!" yazar.

## Arkadaşını davet et

Lobideki **Arkadaşını davet et** butonu oyunun adresini QR kod ve link olarak gösterir. Telefonla QR okutan direkt oyuna girer. **Kopyala** adresi panoya alır, telefonda **Paylaş** ile WhatsApp vb. üzerinden gönderilebilir. Adres sayfanın açıldığı adresten otomatik alınır (ör. `http://213.14.151.79:25566/`).

## Admin

Adı **ika**, **ika1** veya **ika2** olan oyuncu (büyük/küçük harf fark etmez), lobide çıkan kutuya **admin şifresini** girince admin olur. Varsayılan şifre `mandalina`; sunucuda `ADMIN_PASSWORD` ortam değişkeniyle değiştirilebilir (Docker'da `ADMIN_PASSWORD=... docker compose up -d --build`).

Admin, lobideki oyuncu kartlarındaki butonlarla:
- **👁️** oyuncuyu izleyiciye alır, **🎮** izleyiciyi tekrar oyuncu yapar,
- **✖** oyuncuyu lobiden atar (atılanın bağlantısı kesilir; sayfayı yenileyip tekrar girebilir).

Admin adının yanında 🛠️ görünür. Adını admin olmayan bir isimle değiştirirse yetkisi gider. Aynı sekmede sayfa yenilenince giriş otomatik tekrarlanır. Bir bağlantıdan en fazla 10 şifre denemesi yapılabilir.

## Admin ayar paneli

Admin girişi yapan, lobide **Oyun ayarları** bölümünden bir sonraki oyunun ayarlarını kaydırıcılarla değiştirebilir (**Varsayılan** hepsini sıfırlar). Diğer oyuncular lobide sadece değiştirilmiş ayarların özetini görür.

| Ayar | Aralık | Varsayılan |
| --- | --- | --- |
| Oyun süresi | 1–10 dk | 3 dk |
| Kazanma sayısı (herkes tek) | 2–15 | 5 |
| Takım kazanma tabanı / oyuncu başına ek | 2–20 / 0–5 | 5 / 2 |
| Mantar çıkma hızı | ×0.5–×3 | ×1 |
| Mantar bozulma | kapalı veya 5–60 sn | 20 sn |
| Dash bekleme | 0.5–6 sn | 2.5 sn |
| Kapmak için vuruş | 1–5 | 3 |

## Bozulan mantar

Yerde (merkez alan dahil) **20 saniyeden** uzun kalan mantar bozulup kaybolur. Son 5 saniyede küçülür ve giderek hızlanan bir yanıp sönmeyle uyarır. Bozulunca küçük bir duman çıkar. Takım modunda bozulan mantar toplam sınırdan düşer, yerine yenisi çıkabilir. Süre admin panelinden değiştirilebilir veya kapatılabilir.

## Profil

Her cihaz kendi profilini tutar (tarayıcıda saklanır): oynanan oyun, galibiyet, kazanma oranı, toplam çalma, kapma ve dash. Lobide adının altında seviyen görünür:

| Seviye | Koşul |
| --- | --- |
| Çaylak | ilk oyunlar |
| Toplayıcı | 5+ oyun |
| Usta | 10+ galibiyet |
| Efsane | 25+ galibiyet |

Profil cihazdan geldiği için doğrulanmaz; eğlence amaçlıdır.

## Bağlantı kopması

Oyun sırasında bağlantın koparsa (internet gitti, sayfa yenilendi) **30 saniye** içinde aynı sekmeden geri dönersen oyuna kaldığın yerden devam edersin: aynı takım, aynı kasa, aynı istatistikler. Beklerken karakterin olduğu yerde soluk ve 📶 işaretiyle durur, sırtındaki mantar yere düşer, kasasını savunamaz. 30 saniyede dönmezsen oyundan çıkmış sayılırsın.

## Oyun sonu

- Kazanan ve kasa sıralaması.
- **Ödüller:** 🫳 Kasa Hırsızı, 🥊 Kapma Ustası, 💥 Buldozer (dash), 🎁 Hediyeci, 😵 Kurban, 👟 Maratoncu.
- Herkesin istatistik tablosu: kasaya koyduğu, çaldığı, kaptığı, dash ile sersemlettiği, mantarı kapılma sayısı, yürüdüğü mesafe.

## Görseller

Elle çizilmiş görseller `client/assets/` içinde (kırpılmış ve küçültülmüş WebP, toplam ~350 KB):

| Dosya | Nerede |
| --- | --- |
| `mushroom-speed/slow/reverse/blind/ghost/dizzy.webp` | Yerdeki, sırttaki, kasadaki ve uçan mantarlar; lobideki mantar listesi ve arka plan |
| `bush-1.webp`, `bush-2.webp` | Çalılar (haritada dönüşümlü); haritanın kenarındaki çit ve dışındaki orman (beş renk tonunda) |
| `tree.webp` | Haritanın dışındaki ormanda, çalıların arasında ağaçlar (çoğu arka sıralarda) |
| `grass.webp` | Zemin (aynalanmış, dikişsiz döşenen karo); harita dışında koyulaşarak devam eder |
| `logo-mushroom.webp` | Lobideki logo |

Görsel yüklenemezse oyun eski kod çizimine geri döner. Mantar renkleri (`shared/constants.js` → `MUSHROOMS.*.color`; etki halkası, noktalar) görsellere uyduruldu. Yeni görsel eklerken kenarlardaki boşluğu kırpıp küçültün; kaynak dosyalar çok büyük (2360×1640).

## Sesler

`client/assets/sounds/` içinde (gelen mp3'lerden: baştaki/sondaki sessizlik kırpıldı, seviyeler eşitlendi, AAC `.m4a`, toplam ~185 KB):

| Ses | Ne zaman |
| --- | --- |
| `countdown` | Lobide 3-2-1 geri sayımı başlayınca |
| `equip` / `unequip` | Mantar sırta alınınca / yere bırakılınca |
| `mushroom_place_base` | Mantar kasaya düşünce |
| `steal` | Kasadan çalınca, mantar kapılınca |
| `punch` | Vuruş, kapma, dash çarpması |
| `stun` | Biri sersemleyince |
| `dash` | Dash atılınca |
| `mantarspawn` | Mantar çıkınca |
| `walk` | Kendi karakterin yürürken (döngü) |
| `victory` | Oyun bir kazananla bitince (kaybedenlerde daha kısık) |

Sesler olduğu yerden gelir: uzaklaştıkça kısılır (1000 birimden ötesi duyulmaz) ve sağ/sol kulağa göre ayarlanır. Lobide ve oyunda sağ üstteki **Ses** butonu ya da klavyede **M** ile kapatılır; tercih cihazda saklanır. Tarayıcılar sesi ancak ilk dokunuştan/tuştan sonra başlatır.

## Teknik yapı

Sunucu otoriter (server-authoritative): oyuncular sadece yön, aksiyon ve dash tuşu gönderir. Bütün kurallar sunucuda işler, sunucu da oyunun durumunu saniyede 20 kez herkese yayınlar. Client sadece çizer, hareketleri yumuşatır ve efektleri oynatır.

| Dosya | Ne yapar |
| --- | --- |
| `server/index.js` | Express ile dosyaları sunar, Socket.IO olaylarını lobiye/oyuna yönlendirir |
| `server/lobby.js` | Lobi: isimler, hazır durumu, mod seçimi, geri sayım |
| `server/game.js` | Oyunun kuralları: harita (çalı, çamur, merkez), mantar çıkarma, al/bırak/koy/çal/vur/dash, sersemleme, kasa savunması, takımlar, istatistikler, kazanma |
| `shared/constants.js` | Sunucu ve client'ın ortak kullandığı bütün ayarlar |
| `client/main.js` | Lobi, takip kamerası, canvas çizimi, efektler, emote'lar, joystick, tuşlar, skor tablosu, sonuç ekranı |
| `client/feel.js` | Sadece görsel his ve titreşim: toz, uçan mantarlar, kamera önden bakma/zoom, mantar etkilerinin görüntüsü, tehlike/lider uyarıları, skor animasyonu, BAŞLA!/kazanma anı |
| `client/index.html` | Giriş ekranı ve sonuç ekranının HTML/CSS'i |
| `client/manifest.json`, `client/icon.svg` | "Ana ekrana ekle" ile tam ekran uygulama |
| `test/` | `npm test` ile çalışan testler (lobi, sunucu, oyun döngüsü, oyun mekanikleri) |

### Ayarları değiştirmek

Oyunun dengesi `shared/constants.js` içinden değiştirilir. Önemlileri:

| Ayar | Şu anki değer | Ne işe yarar |
| --- | --- | --- |
| `WIN_COUNT` | 5 | Herkes tek modunda kazanmak için gereken mantar |
| `TEAM_WIN_BASE` / `TEAM_WIN_PER_PLAYER` | 5 / 2 | Takım kazanma sayısı = 5 + 2 × (takım büyüklüğü − 1) |
| `teamMushroomCap()` | 2 × kazanma − 1 | Takım modunda aynı anda var olabilecek en fazla mantar (1'erli 9, 2'şerli 13, 3'erli 17, 5'erli 25) |
| `GAME_DURATION` | 180 | Oyun süresi (sn) |
| `MAP_RADIUS_BASE` / `MAP_RADIUS_PER_PLAYER` | 650 / 95 | Harita yarıçapı (2 kişi: 840, 10 kişi: 1600) |
| `TACKLE_HITS` / `TACKLE_RANGE` / `TACKLE_DECAY` | 3 / 80 / 1000 | Kapma için vuruş sayısı, menzil, sayacın 1 düşme süresi (ms) |
| `HOOK_PULL` | 45 | Her vuruşta kancayla çekme mesafesi |
| `SNATCH_STUN` | 1500 | Mantarı kapılanın sersemleme süresi (ms) |
| `DASH_SPEED` / `DASH_TIME` / `DASH_COOLDOWN` / `DASH_STUN` | 1300 / 180 / 2500 / 1300 | Dash hızı, süresi, bekleme süresi, çarptığın kişinin sersemleme süresi |
| `DASH_KNOCKBACK` / `DASH_KNOCKBACK_DEFENDER` | 90 / 220 | Dash ile çarpılanın itilme mesafesi; kasasını savunuyorsa |
| `DASH_TACKLE_HITS` | 1 | Mantar taşıyana dash ile çarpmanın kaç vuruş saydığı |
| `RECONNECT_WINDOW` | 30 | Bağlantısı kopanın geri dönebileceği süre (sn) |
| `BUSH_COUNT_PER_1000R` / `BUSH_REVEAL` | 6 / 110 | Çalı sayısı, çalıdakini görebileceğin mesafe |
| `MUD_COUNT_PER_1000R` / `MUD_MULT` | 3 / 0.5 | Çamur sayısı, çamurda hız çarpanı |
| `HOT_RADIUS` / `HOT_FACTOR` / `HOT_MAX` | 190 / 36 / 2 | Merkez alan boyutu; spawn aralığı = 36 / √oyuncu sn; içinde en fazla mantar |
| `SPAWN_FACTOR` / `SPAWN_EXP` | 56 / 0.75 | Genel mantar çıkma aralığı = 56 / oyuncu^0.75 sn, ±%30 rastgele |
| `RUSH_SECONDS` / `RUSH_MULT` | 30 / 2 | Mantar yağmuru: son kaç saniye, kaç kat hızlı |

Spawn ayarları bot simülasyonuyla, bir oyunun 2–3 dakika sürmesi hedeflenerek seçildi (botlarla 2–10 oyuncu ve takım modunda medyan ~95–155 sn; gerçek oyuncular daha yavaş olduğu için biraz daha uzun sürer). Oyun çok kısa gelirse `SPAWN_FACTOR` ve `HOT_FACTOR`'u artırın.

> Not: `shared/` ve `client/` dosyaları tarayıcıda uzun süre önbellekte tutulur. Bu dosyalarda değişiklik yaptıktan sonra `client/index.html` içindeki `?v=22` sayılarını bir artırın.

## Çalıştırma

```bash
npm install
npm run dev
npm test
```

Sonra tarayıcıda `http://localhost:3000` adresini aç. Aynı Wi-Fi'deki telefonlardan `http://<bilgisayarın-ip-adresi>:3000` ile girilebilir. Sunucuya Docker ile kurmak için README'deki **Deploy** bölümüne bakın (port 25566).

## Bilinen eksikler

- Tarayıcıda 4 oyuncuyla (takım modu) test edildi; 10 kişilik oyun sadece bot simülasyonunda denendi.
- Gerçek telefonda dokunmatik kontroller, dash tuşu, tam ekran ve sarsıntı hissi test edilmedi.
- Ses yok.
