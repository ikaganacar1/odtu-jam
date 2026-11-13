# 🍄 Mantar Kapışması — Oyun Özeti

2–4 kişilik, tarayıcıda oynanan çok oyunculu bir oyun. Telefonda **yatay ekranda** oynanmak için tasarlandı, bilgisayarda klavyeyle de oynanabiliyor. Hiç görsel/ses dosyası yok; her şey canvas'a kodla çiziliyor.

## Amaç

Haritada çıkan mantarları toplayıp **kendi kasana** taşı. Kasasında ilk **5 mantarı** biriktiren kazanır.

## Kurallar

1. Her oyuncu haritanın bir köşesindeki **kendi kasasının üstünde** doğar.
2. Haritada **rastgele zamanlarda** (1.5–4 sn arası), **rastgele yerlerde** mantar çıkar. Yerde aynı anda en fazla 6 mantar olur. Kasaların hemen dibinde mantar çıkmaz.
3. Sırtında aynı anda **sadece 1 mantar** taşıyabilirsin.
4. Mantarı kendi kasana götürüp bırakınca kasana eklenir.
5. **Diğer oyuncuların kasalarından mantar çalabilirsin.** Kasaya en son konan mantar çalınır. Kendi kasandan mantar geri alamazsın.
6. **Her mantarın bir yan etkisi vardır.** Mantarı kim alırsa — yerden de alsa, kasadan çalsa da — o etki ona uygulanır. Yani bir mantar el değiştirdikçe etkisi her yeni sahibine de geçer.
7. Kasasında **5 mantar** olan oyuncu anında kazanır.

### Oyun nasıl biter?

| Durum | Sonuç |
| --- | --- |
| Biri kasasında 5 mantara ulaştı | O oyuncu kazanır |
| 5 dakika doldu | Kasasında en çok mantar olan kazanır, eşitlikte berabere |
| Diğer herkes oyundan çıktı | Kalan son oyuncu kazanır |

Oyundan çıkan oyuncunun sırtındaki mantar yere düşer. Kasası haritada kalır ve hâlâ çalınabilir.

## Mantarlar

Etkiler mantarı aldığın anda başlar ve süre dolunca biter. Farklı mantarların etkileri aynı anda üst üste binebilir.

| Mantar | Renk | Süre | Etki |
| --- | --- | --- | --- |
| **Hızlı** | 🔴 kırmızı | 5 sn | 1.8 kat hızlı koşarsın |
| **Ağır** | 🔵 lacivert | 5 sn | Hızın yarıdan aşağı düşer (0.45 kat) |
| **Ters** | 🟣 mor | 5 sn | Kontroller ters döner |
| **Kör** | 🟤 gri | 5 sn | Ekran kararır, sadece etrafındaki küçük bir alanı görürsün |
| **Hayalet** | ⚪ beyaz | 6 sn | Diğerleri seni göremez — sadece sırtındaki mantar havada süzülür |
| **Sarhoş** | 🩷 pembe | 5 sn | Yalpalayarak yürürsün, gittiğin yön sürekli sağa sola kayar |

Etkisi altındaki oyuncuların etrafında, mantarın renginde dönen bir halka görünür.

## Kontroller

| | Telefon | Klavye |
| --- | --- | --- |
| Hareket | Ekranın sol tarafında parmağını sürükle (sanal joystick) | WASD / ok tuşları |
| Aksiyon | Sağ kenardaki yuvarlak tuş | Boşluk / E |

**Tek bir aksiyon tuşu** var; ne yapacağı nerede durduğuna göre değişir. Tuşun üstünde o an ne yapacağı yazar:

- Sırtında mantar varsa:
  - Kendi kasanın alanındaysan → **Koy** (kasaya ekler)
  - Başka bir yerdeysen → **Bırak** (yere bırakır, isteyen alabilir)
- Sırtın boşsa:
  - Yakınında yerde mantar varsa → **Al**
  - Başka birinin kasasının alanındaysan ve kasada mantar varsa → **Çal**

## Ekran

- **Üstte skor tablosu:** herkesin rengi, adı, kasasındaki mantar sayısı (`3/5`), sırtında mantar taşıyıp taşımadığı (`+🍄`) ve kalan süre.
- **Altta:** sana etki eden mantarlar ve kalan süreleri.
- **Bildirimler:** "X, Y kasasından çaldı!", "X kasaya koydu (3/5)", aldığın mantarın ne yaptığı.
- Haritanın tamamı her zaman ekranda görünür; kamera takibi yok.
- Telefon dikey tutulursa "Cihazını yatay çevir" uyarısı çıkar. Android'de oyun sırasındaki ilk dokunuşta tam ekrana geçip ekranı yatay kilitlemeye çalışır; iOS Safari bunu desteklemiyor.

## Lobi

- Adını yazıp **Hazırım**'a bas. En az 2 kişi varken herkes hazır olunca 3 saniyelik geri sayımla oyun başlar.
- En fazla 4 oyuncu girebilir. Oyun sürerken gelen kişi **izleyici** olarak oyunu izler, oyun bitince lobiye katılır.
- Oyun bitince sonuç ekranı çıkar; 10 saniye sonra (ya da butona basınca) lobiye dönülür.

## Teknik yapı

Sunucu otoriter (server-authoritative): oyuncular sadece yön ve aksiyon tuşu gönderir. Bütün kurallar sunucuda işler, sunucu da oyunun durumunu saniyede 20 kez herkese yayınlar. Client sadece çizer ve hareketleri yumuşatır.

| Dosya | Ne yapar |
| --- | --- |
| `server/index.js` | Express ile dosyaları sunar, Socket.IO olaylarını lobiye/oyuna yönlendirir |
| `server/lobby.js` | Lobi: isimler, hazır durumu, geri sayım |
| `server/game.js` | Oyunun kuralları: mantar çıkarma, alma/bırakma/çalma, etkiler, kazanma |
| `shared/constants.js` | Sunucu ve client'ın ortak kullandığı bütün ayarlar |
| `client/main.js` | Lobi ekranı, canvas çizimi, joystick, aksiyon tuşu, skor tablosu |
| `client/network/socket.js` | Socket.IO bağlantısı |

### Ayarları değiştirmek

Oyunun dengesi `shared/constants.js` içinden değiştirilir:

| Ayar | Şu anki değer | Ne işe yarar |
| --- | --- | --- |
| `WIN_COUNT` | 5 | Kazanmak için gereken mantar |
| `GAME_DURATION` | 300 | Oyun süresi (sn) |
| `MIN_PLAYERS` / `MAX_PLAYERS` | 2 / 4 | Oyuncu sayısı |
| `PLAYER_SPEED` | 230 | Normal yürüme hızı |
| `MUSHROOM_SPAWN_MIN` / `MAX` | 1500 / 4000 | Mantar çıkma aralığı (ms) |
| `MAX_GROUND_MUSHROOMS` | 6 | Yerde aynı anda en fazla mantar |
| `MUSHROOMS.*.duration` | 5000–6000 | Her mantarın etki süresi (ms) |
| `SPEED_MULT` / `SLOW_MULT` | 1.8 / 0.45 | Hızlı / Ağır mantar çarpanı |
| `BLIND_RADIUS` | 110 | Kör mantarda görebildiğin alan |

**Yeni mantar eklemek için:** `MUSHROOMS` listesine yeni bir tür ekle (isim, renk, süre, açıklama). Etkisini `server/game.js` içindeki `tick()` fonksiyonunda uygula; ekranda farklı görünmesi gerekiyorsa `client/main.js`'te çiz.

> Not: `shared/` ve `client/` dosyaları tarayıcıda uzun süre önbellekte tutulur. Bu dosyalarda değişiklik yaptıktan sonra `client/index.html` içindeki `?v=3` sayılarını bir artırın, yoksa oyuncular eski sürümü görmeye devam edebilir.

## Çalıştırma

```bash
npm install
npm run dev
```

Sonra tarayıcıda `http://localhost:3000` adresini aç. Aynı Wi-Fi'deki telefonlardan `http://<bilgisayarın-ip-adresi>:3000` ile girilebilir. Sunucuya Docker ile kurmak için README'deki **Deploy** bölümüne bakın (port 25566).

## Bilinen eksikler

- Şimdiye kadar sadece 2 oyuncuyla test edildi. 4 kişilik oyun ve süre dolunca biten oyun henüz denenmedi.
- Gerçek telefonda dokunmatik kontroller test edilmedi (sadece tarayıcıda telefon ekranı taklit edilerek denendi).
- Bağlantısı kopan oyuncu oyuna geri dönemez, oyundan çıkmış sayılır.
- Ses ve görsel dosya yok; karakterler daire, mantarlar kodla çizilmiş şekiller.
