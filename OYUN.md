# 🍄 Mantar Kapışması — Oyun Özeti

2–10 kişilik, tarayıcıda oynanan çok oyunculu bir oyun. Telefonda **yatay ekranda** oynanmak için tasarlandı, bilgisayarda klavyeyle de oynanabiliyor. Hiç görsel/ses dosyası yok; her şey canvas'a kodla çiziliyor.

## Amaç

Haritada çıkan mantarları toplayıp **kendi kasana** taşı. Kasasında ilk **5 mantarı** biriktiren kazanır. Mantarlar az çıkar; kazanmak için büyük ihtimalle başkalarından çalman gerekecek.

## Harita ve görüş

- Harita **daire** şeklinde ve büyük. Oyuncu sayısı arttıkça harita da büyür.
- Kasalar haritanın kenarına yakın bir çember üzerinde, eşit aralıklarla dizilir. Her oyuncu kendi kasasının üstünde doğar.
- Kamera seni takip eder ve **sadece etrafındaki bir alanı görürsün**. Dışarısı karanlıktır; oradaki oyuncular ve mantarlar görünmez.
- Kendi kasan görüş alanının dışındaysa, ekranda kasanı gösteren bir ok ve uzaklığı çıkar.

## Kurallar

1. Haritada **rastgele zamanlarda, rastgele yerlerde** mantar çıkar. Kasaların dibinde çıkmaz.
2. Sırtında aynı anda **sadece 1 mantar** taşıyabilirsin.
3. Mantarı **kendi kasana** koyunca kasana eklenir.
4. Mantarı **bilerek başkasının kasasına** da koyabilirsin. Örneğin kötü etkili bir mantarı, onu çalacak kişiye tuzak olsun diye oraya bırakabilirsin. Dikkat: o mantar kasa sahibinin sayısına eklenir.
5. **Başkasının kasasından çalabilirsin.** Kasaya en son konan mantar çalınır. Kendi kasandan mantar geri alamazsın.
6. **Mantar taşıyan birine 3 kez vurarak** mantarını kapabilirsin. Bunun için sırtının boş olması ve ona yakın durman gerekir. Vuruşlar arasında 1.5 saniyeden fazla beklersen sayaç sıfırlanır.
7. **Her mantarın bir yan etkisi vardır.** Mantarı kim alırsa o etkilenir: yerden alan da, kasadan çalan da, vurup kapan da. Mantar el değiştirdikçe etkisi her yeni sahibine geçer.
8. Kasasında **5 mantar** olan oyuncu anında kazanır. Bu, başkası onun kasasına koyduğu için olsa bile geçerlidir.

### Oyun nasıl biter?

| Durum | Sonuç |
| --- | --- |
| Biri kasasında 5 mantara ulaştı | O oyuncu kazanır |
| 3 dakika doldu | Kasasında en çok mantar olan kazanır, eşitlikte berabere |
| Diğer herkes oyundan çıktı | Kalan son oyuncu kazanır |

Oyundan çıkan oyuncunun sırtındaki mantar yere düşer. Kasası haritada kalır ve hâlâ çalınabilir.

## Mantarlar

Etkiler mantarı aldığın anda başlar ve süre dolunca biter. Farklı mantarların etkileri aynı anda üst üste binebilir.

| Mantar | Renk | Süre | Etki |
| --- | --- | --- | --- |
| **Hızlı** | 🔴 kırmızı | 5 sn | 1.7 kat hızlı koşarsın |
| **Ağır** | 🔵 lacivert | 5 sn | Hızın yarıya düşer |
| **Ters** | 🟣 mor | 5 sn | Kontroller ters döner |
| **Kör** | 🟤 gri | 5 sn | Görüş alanın çok küçülür |
| **Hayalet** | ⚪ beyaz | 6 sn | Diğerleri seni göremez, sadece sırtındaki mantar havada süzülür |
| **Sarhoş** | 🩷 pembe | 5 sn | Yalpalayarak yürürsün |

Etkisi altındaki oyuncuların etrafında, mantarın renginde dönen bir halka görünür.

## Kontroller

| | Telefon | Klavye |
| --- | --- | --- |
| Hareket | Ekranın sol tarafında parmağını sürükle (sanal joystick) | WASD / ok tuşları |
| Aksiyon | Sağ kenardaki yuvarlak tuş | Boşluk / E |

**Tek bir aksiyon tuşu** var; ne yapacağı nerede durduğuna göre değişir ve tuşun üstünde yazar:

- Sırtında mantar varsa:
  - Kendi kasandaysan → **Koy**
  - Başkasının kasasındaysan → **Ona koy**
  - Başka bir yerdeysen → **Bırak** (yere bırakır)
- Sırtın boşsa (bu sırayla):
  - Yakınında yerde mantar varsa → **Al**
  - Yakınında mantar taşıyan biri varsa → **Vur 1/3**, **Vur 2/3**, **Vur 3/3** (üçüncüde mantarı kaparsın; tuş turuncu olur)
  - Başkasının kasasındaysan ve kasada mantar varsa → **Çal**

## Vuruş hissiyatı

- Vurulan oyuncu bir an beyaz parlar ve ezilir, etrafına sarı kıvılcımlar saçılır, üstünde `1/3`, `2/3` yazar.
- Vuran ve vurulan için **ekran sarsılır**. Mantar kapılınca, kasadan mantar çalınınca, kasaya mantar koyunca ve oyun bitince de sarsıntı olur; sarsıntının şiddeti olayın büyüklüğüne göre değişir.
- Kimin vurulmakta olduğu, oyuncunun altındaki 3 noktalık sayaçtan görünür.

## Ekran

- **Sol üstte skor tablosu:** herkes kasasındaki mantar sayısına göre sıralı, sırtında mantar taşıyanın yanında mantar renginde bir nokta görünür.
- **Üstte ortada** kalan süre. Son 20 saniyede kırmızıya döner.
- **Altta** sana etki eden mantarlar ve kalan süreleri.
- **Bildirimler:** kapma, çalma, kasaya koyma, başkasının kasasına koyma.
- İzleyiciler haritanın tamamını, sis olmadan görür.

## Lobi

- Adını yaz, **Hazırım**'a bas. En az 2 kişi varken herkes hazır olunca 3 saniyelik geri sayımla oyun başlar.
- En fazla **10 oyuncu** girebilir. Oyun sürerken gelen kişi izleyici olur, oyun bitince lobiye katılır.

## Teknik yapı

Sunucu otoriter (server-authoritative): oyuncular sadece yön ve aksiyon tuşu gönderir. Bütün kurallar sunucuda işler, sunucu da oyunun durumunu saniyede 20 kez herkese yayınlar. Client sadece çizer, hareketleri yumuşatır ve efektleri (sarsıntı, kıvılcım) oynatır.

| Dosya | Ne yapar |
| --- | --- |
| `server/index.js` | Express ile dosyaları sunar, Socket.IO olaylarını lobiye/oyuna yönlendirir |
| `server/lobby.js` | Lobi: isimler, hazır durumu, geri sayım |
| `server/game.js` | Oyunun kuralları: daire harita, mantar çıkarma, al/bırak/koy/çal/vur, etkiler, kazanma |
| `shared/constants.js` | Sunucu ve client'ın ortak kullandığı bütün ayarlar |
| `client/main.js` | Lobi, kamera + görüş sisi, canvas çizimi, ekran sarsıntısı, joystick, aksiyon tuşu, skor tablosu |
| `client/index.html` | Giriş ekranı ve sonuç ekranının HTML/CSS'i |
| `client/network/socket.js` | Socket.IO bağlantısı |

### Ayarları değiştirmek

Oyunun dengesi `shared/constants.js` içinden değiştirilir:

| Ayar | Şu anki değer | Ne işe yarar |
| --- | --- | --- |
| `WIN_COUNT` | 5 | Kazanmak için gereken mantar |
| `GAME_DURATION` | 180 | Oyun süresi (sn) |
| `MIN_PLAYERS` / `MAX_PLAYERS` | 2 / 10 | Oyuncu sayısı |
| `MAP_RADIUS_BASE` / `MAP_RADIUS_PER_PLAYER` | 650 / 95 | Harita yarıçapı = taban + oyuncu başına ek (2 kişi: 840, 10 kişi: 1600) |
| `VISION_RADIUS` | 380 | Etrafında görebildiğin alan |
| `CAMERA_VIEW_HEIGHT` | 800 | Ekranın dikeyde gösterdiği alan (küçültürsen yakınlaşır) |
| `PLAYER_SPEED` | 260 | Normal yürüme hızı |
| `TACKLE_HITS` / `TACKLE_RANGE` / `TACKLE_WINDOW` | 3 / 80 / 1500 | Kapmak için vuruş sayısı, menzil, vuruşlar arası en fazla süre (ms) |
| `SPAWN_FACTOR` / `SPAWN_EXP` | 36 / 0.75 | Mantar çıkma aralığı = 36 / oyuncu^0.75 sn (2 kişi ≈ 21 sn, 4 ≈ 13 sn, 10 ≈ 6 sn), ±%30 rastgele |
| `MAX_GROUND_PER_PLAYER` | 0.6 | Yerde aynı anda en fazla ⌈oyuncu × 0.6⌉ + 1 mantar |
| `MUSHROOMS.*.duration` | 5000–6000 | Her mantarın etki süresi (ms) |

Mantar çıkma ayarları, botlarla yapılan simülasyonda bir oyunun 2–3 dakika sürmesi hedeflenerek seçildi. Gerçek oyuncularla oynayıp gerekirse `SPAWN_FACTOR`'u değiştirin: değer artarsa mantar azalır ve oyun uzar.

**Yeni mantar eklemek için:** `MUSHROOMS` listesine yeni bir tür ekle (isim, renk, süre, açıklama). Etkisini `server/game.js` içindeki `tick()` fonksiyonunda uygula; ekranda farklı görünmesi gerekiyorsa `client/main.js`'te çiz.

> Not: `shared/` ve `client/` dosyaları tarayıcıda uzun süre önbellekte tutulur. Bu dosyalarda değişiklik yaptıktan sonra `client/index.html` içindeki `?v=4` sayılarını bir artırın, yoksa oyuncular eski sürümü görmeye devam edebilir.

## Çalıştırma

```bash
npm install
npm run dev
```

Sonra tarayıcıda `http://localhost:3000` adresini aç. Aynı Wi-Fi'deki telefonlardan `http://<bilgisayarın-ip-adresi>:3000` ile girilebilir. Sunucuya Docker ile kurmak için README'deki **Deploy** bölümüne bakın (port 25566).

## Bilinen eksikler

- Tarayıcıda 3 oyuncuyla test edildi. 10 kişilik oyun sadece bot simülasyonunda denendi.
- Gerçek telefonda dokunmatik kontroller ve ekran sarsıntısının hissi test edilmedi.
- Bağlantısı kopan oyuncu oyuna geri dönemez, oyundan çıkmış sayılır.
- Ses yok.
