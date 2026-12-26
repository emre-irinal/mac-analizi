# Satranç Maç Analizi – web sürümü (telefon ve bilgisayar)

Chrome eklentisiyle aynı analiz, her tarayıcıda açılan bir web sayfası olarak. Telefonda ana ekrana eklenince uygulama gibi açılır.

## İnternete koymak (GitHub Pages, ücretsiz, bir kez yapılır)

Bu dosyalar bir web sunucusundan açılmalı; telefonda dosyaya çift tıklayarak çalışmaz.

1. github.com'da hesap aç ya da giriş yap.
2. Sağ üstteki **+** → **New repository**. Ad: `mac-analizi`. **Public** seçili kalsın. **Create repository**.
3. Açılan sayfada **uploading an existing file** bağlantısına tıkla.
4. Zip'i bilgisayarında çıkar. `chess-analiz-web` klasörünün **içindeki** her şeyi (index.html, lib, motor, ikonlar… hepsi) seçip sayfaya sürükle. **Commit changes**.
5. Depoda **Settings → Pages**. "Branch" altında **main** ve **/(root)** seç, **Save**.
6. 1–2 dakika sonra sayfan şu adreste açılır: `https://GITHUB-KULLANICI-ADIN.github.io/mac-analizi/`

## Telefonda kullanmak

- Adresi telefonda aç.
- Android (Chrome): sağ üstteki ⋮ menüsü → **Ana ekrana ekle** / **Uygulamayı yükle**.
- iPhone (Safari): Paylaş düğmesi → **Ana Ekrana Ekle**.
- Kullanıcı adını yaz, **Maçları getir**'e bas.
- chess.com uygulamasındaki bir maçı açmak için: maçta **Paylaş → Linki kopyala**, sonra sayfadaki "Tek bir maçı linkiyle aç" kısmına yapıştır.

## Notlar

- Stockfish telefonun içinde çalışır. Derinlik 10–12 telefonda iyi bir dengedir; bir maç 20–60 saniye sürebilir.
- Analiz edilen maçlar telefonun tarayıcısında saklanır.
- Dosyaları güncellemek için GitHub'da aynı yere yeni dosyaları yükleyip üzerine yazman yeterli.
