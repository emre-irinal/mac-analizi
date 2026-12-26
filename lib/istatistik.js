// chess.com Public API'den gelen maçları sadeleştirir ve istatistik çıkarır.
// Bu dosya tarayıcıya ya da DOM'a bağlı değildir; Node.js ile de test edilir.

const BERABERE = new Set(["agreed", "repetition", "stalemate", "insufficient", "50move", "timevsinsufficient"]);

export const SONUC_ADI = {
  win: "Kazandı",
  checkmated: "Mat oldu",
  resigned: "Terk etti",
  timeout: "Süresi bitti",
  abandoned: "Maçı bıraktı",
  agreed: "Anlaşmalı beraberlik",
  repetition: "Üç kez tekrar",
  stalemate: "Pat",
  insufficient: "Yetersiz materyal",
  "50move": "50 hamle kuralı",
  timevsinsufficient: "Süre bitti ama rakipte mat materyali yok",
  lose: "Kaybetti",
};

export const ZAMAN_ADI = { bullet: "Bullet", blitz: "Blitz", rapid: "Rapid", daily: "Günlük" };

const ANAHTAR = new Set(["Defense", "Opening", "Game", "Gambit", "Attack", "System", "Countergambit"]);

// "https://www.chess.com/openings/Sicilian-Defense-Najdorf-Variation-6.Be3-e5"
//   -> { ad: "Sicilian Defense Najdorf Variation", aile: "Sicilian Defense" }
export function acilisAdi(ecoUrl) {
  if (!ecoUrl || typeof ecoUrl !== "string") return { ad: "Bilinmiyor", aile: "Bilinmiyor" };
  const son = decodeURIComponent(ecoUrl.split("/openings/")[1] || "").split(/[?#]/)[0];
  if (!son) return { ad: "Bilinmiyor", aile: "Bilinmiyor" };
  const parcalar = son.split("-");
  const kelimeler = [];
  for (const p of parcalar) {
    if (/^\d/.test(p) || /^(\.\.\.)/.test(p)) break; // hamle dizisi başladı
    if (/^(O-O|[KQRBN]?[a-h]?[1-8]?x?[a-h][1-8])$/.test(p) && kelimeler.length > 1) break;
    kelimeler.push(p);
  }
  const ad = kelimeler.join(" ").replace(/\s+with$/i, "").trim() || "Bilinmiyor";
  let aile = ad;
  for (let i = 0; i < kelimeler.length; i++) {
    if (ANAHTAR.has(kelimeler[i])) { aile = kelimeler.slice(0, i + 1).join(" "); break; }
  }
  return { ad, aile };
}

// PGN içinden başlık değeri okur: [Anahtar "değer"]
export function pgnBaslik(pgn, anahtar) {
  if (!pgn) return "";
  const m = pgn.match(new RegExp('\\[' + anahtar + ' "([^"]*)"\\]'));
  return m ? m[1] : "";
}

// PGN hamle bölümündeki saat yorumları: {[%clk 0:02:59.9]} -> saniye dizisi (her yarım hamle için)
export function saatler(pgn) {
  if (!pgn) return [];
  const sonuc = [];
  const re = /\[%clk\s+(\d+):(\d+):(\d+(?:\.\d+)?)\]/g;
  let m;
  while ((m = re.exec(pgn))) sonuc.push(+m[1] * 3600 + +m[2] * 60 + parseFloat(m[3]));
  return sonuc;
}

// PGN'deki SAN hamlelerini sırayla çıkarır (yorumları, numaraları, sonucu atar).
export function sanHamleler(pgn) {
  if (!pgn) return [];
  let govde = pgn.replace(/^\s*\[[^\]]*\]\s*$/gm, ""); // başlıklar
  govde = govde.replace(/\{[^}]*\}/g, " ").replace(/\([^)]*\)/g, " ").replace(/\$\d+/g, " ");
  return govde
    .split(/\s+/)
    .map((t) => t.replace(/^\d+\.(\.\.)?/, ""))
    .filter((t) => t && !/^(1-0|0-1|1\/2-1\/2|\*)$/.test(t) && !/^\d+\.+$/.test(t));
}

function zamanKontrolu(tc) {
  // "180", "180+2", "1/259200"
  if (!tc) return { baz: 0, ek: 0, metin: "?" };
  if (tc.includes("/")) {
    const gun = Math.round(+tc.split("/")[1] / 86400);
    return { baz: 0, ek: 0, metin: gun + " gün/hamle" };
  }
  const [b, e] = tc.split("+").map(Number);
  const dk = b / 60;
  return { baz: b, ek: e || 0, metin: (dk >= 1 ? (Number.isInteger(dk) ? dk : dk.toFixed(1)) + " dk" : b + " sn") + (e ? " + " + e : "") };
}

// API maçını, kullanıcının bakış açısından sade bir kayda çevirir.
export function macKaydi(oyun, kullanici) {
  const ad = (kullanici || "").toLowerCase();
  const beyazMi = (oyun.white?.username || "").toLowerCase() === ad;
  const siyahMi = (oyun.black?.username || "").toLowerCase() === ad;
  if (!beyazMi && !siyahMi) return null;
  const ben = beyazMi ? oyun.white : oyun.black;
  const rakip = beyazMi ? oyun.black : oyun.white;
  const sonucKod = ben.result;
  const sonuc = sonucKod === "win" ? "G" : BERABERE.has(sonucKod) ? "B" : "M";
  // Bitiş nedeni: kaybedenin ya da berabere kodunun nedeni
  const neden = sonuc === "G" ? rakip.result : sonucKod;
  const ecoUrl = oyun.eco || pgnBaslik(oyun.pgn, "ECOUrl");
  const { ad: acilis, aile } = acilisAdi(ecoUrl);
  const hamleler = sanHamleler(oyun.pgn);
  const tc = zamanKontrolu(oyun.time_control);
  const benimSaat = saatler(oyun.pgn).filter((_, i) => (i % 2 === 0) === beyazMi);
  const tarih = new Date((oyun.end_time || 0) * 1000);
  const dogruluk = oyun.accuracies ? (beyazMi ? oyun.accuracies.white : oyun.accuracies.black) : null;
  const rakipDogruluk = oyun.accuracies ? (beyazMi ? oyun.accuracies.black : oyun.accuracies.white) : null;
  return {
    url: oyun.url,
    id: (oyun.url || "").split("/").pop(),
    pgn: oyun.pgn || "",
    renk: beyazMi ? "beyaz" : "siyah",
    sonuc,
    sonucKod,
    neden,
    zamanSinifi: oyun.time_class || "?",
    zamanKontrolu: oyun.time_control || "",
    zamanMetni: tc.metin,
    bazSure: tc.baz,
    puanli: !!oyun.rated,
    kural: oyun.rules || "chess",
    tarih,
    benimPuan: ben.rating,
    rakip: rakip.username,
    rakipPuan: rakip.rating,
    acilis,
    acilisAilesi: aile,
    eco: pgnBaslik(oyun.pgn, "ECO"),
    ecoUrl,
    hamleler,
    hamleSayisi: Math.ceil(hamleler.length / 2),
    ilkHamle: hamleler[0] || "",
    ikinciHamle: hamleler[1] || "",
    benimSaat,
    dogruluk: typeof dogruluk === "number" ? dogruluk : null,
    rakipDogruluk: typeof rakipDogruluk === "number" ? rakipDogruluk : null,
  };
}

export function maclariHazirla(oyunlar, kullanici, { sadeceStandart = true } = {}) {
  return oyunlar
    .map((o) => macKaydi(o, kullanici))
    .filter((m) => m && (!sadeceStandart || m.kural === "chess"))
    .sort((a, b) => a.tarih - b.tarih);
}

function bos() { return { toplam: 0, G: 0, B: 0, M: 0 }; }
function ekle(s, m) { s.toplam++; s[m.sonuc]++; return s; }
export function skor(s) { return s.toplam ? ((s.G + s.B / 2) / s.toplam) * 100 : 0; }

function grupla(maclar, anahtarFn) {
  const harita = new Map();
  for (const m of maclar) {
    const k = anahtarFn(m);
    if (k == null) continue;
    if (!harita.has(k)) harita.set(k, { ad: k, ...bos(), maclar: [] });
    const g = harita.get(k);
    ekle(g, m);
    g.maclar.push(m);
  }
  return [...harita.values()].sort((a, b) => b.toplam - a.toplam);
}

function ortalama(dizi) {
  const d = dizi.filter((x) => typeof x === "number" && !isNaN(x));
  return d.length ? d.reduce((a, b) => a + b, 0) / d.length : null;
}

// Zor durum: kullanıcının saati başlangıç süresinin %10'unun altına düştü mü?
function zamanSikintisi(m) {
  if (!m.bazSure || !m.benimSaat.length) return false;
  return Math.min(...m.benimSaat) < Math.max(10, m.bazSure * 0.1);
}

export function ozet(maclar) {
  const genel = bos();
  maclar.forEach((m) => ekle(genel, m));

  const renk = { beyaz: bos(), siyah: bos() };
  maclar.forEach((m) => ekle(renk[m.renk], m));

  const zamanSiniflari = grupla(maclar, (m) => m.zamanSinifi);
  const nedenler = {
    kazanma: grupla(maclar.filter((m) => m.sonuc === "G"), (m) => m.neden),
    kaybetme: grupla(maclar.filter((m) => m.sonuc === "M"), (m) => m.neden),
    beraberlik: grupla(maclar.filter((m) => m.sonuc === "B"), (m) => m.neden),
  };

  const acilisBeyaz = grupla(maclar.filter((m) => m.renk === "beyaz"), (m) => m.acilisAilesi);
  const acilisSiyah = grupla(maclar.filter((m) => m.renk === "siyah"), (m) => m.acilisAilesi);
  const varyantlar = grupla(maclar, (m) => m.acilis + " (" + m.renk + ")");

  const ilkHamleler = grupla(maclar.filter((m) => m.renk === "beyaz"), (m) => m.ilkHamle || null);
  const siyahCevaplar = grupla(maclar.filter((m) => m.renk === "siyah" && m.ikinciHamle), (m) => "1." + m.ilkHamle + " " + m.ikinciHamle);

  const rakipler = grupla(maclar, (m) => m.rakip);

  // Rakip puan farkına göre
  const farkGrubu = (m) => {
    const f = (m.rakipPuan || 0) - (m.benimPuan || 0);
    if (f <= -200) return "200+ puan düşük";
    if (f <= -50) return "50–200 puan düşük";
    if (f < 50) return "Denk (±50)";
    if (f < 200) return "50–200 puan yüksek";
    return "200+ puan yüksek";
  };
  const SIRA = ["200+ puan düşük", "50–200 puan düşük", "Denk (±50)", "50–200 puan yüksek", "200+ puan yüksek"];
  const puanFarki = grupla(maclar, farkGrubu).sort((a, b) => SIRA.indexOf(a.ad) - SIRA.indexOf(b.ad));

  const GUNLER = ["Pazar", "Pazartesi", "Salı", "Çarşamba", "Perşembe", "Cuma", "Cumartesi"];
  const gunler = grupla(maclar, (m) => GUNLER[m.tarih.getDay()])
    .sort((a, b) => ((GUNLER.indexOf(a.ad) + 6) % 7) - ((GUNLER.indexOf(b.ad) + 6) % 7));
  const saatDilimi = (m) => {
    const s = m.tarih.getHours();
    if (s < 6) return "Gece (00–06)";
    if (s < 12) return "Sabah (06–12)";
    if (s < 18) return "Öğleden sonra (12–18)";
    return "Akşam (18–24)";
  };
  const DSIRA = ["Sabah (06–12)", "Öğleden sonra (12–18)", "Akşam (18–24)", "Gece (00–06)"];
  const saatler = grupla(maclar, saatDilimi).sort((a, b) => DSIRA.indexOf(a.ad) - DSIRA.indexOf(b.ad));

  const uzunluk = (m) => {
    const h = m.hamleSayisi;
    if (h <= 20) return "Kısa (≤20 hamle)";
    if (h <= 40) return "Orta (21–40)";
    if (h <= 60) return "Uzun (41–60)";
    return "Çok uzun (60+)";
  };
  const USIRA = ["Kısa (≤20 hamle)", "Orta (21–40)", "Uzun (41–60)", "Çok uzun (60+)"];
  const uzunluklar = grupla(maclar, uzunluk).sort((a, b) => USIRA.indexOf(a.ad) - USIRA.indexOf(b.ad));

  // Puan geçmişi (zaman sınıfı başına)
  const puanGecmisi = {};
  for (const m of maclar) {
    if (!m.puanli) continue;
    (puanGecmisi[m.zamanSinifi] ||= []).push({ t: m.tarih.getTime(), p: m.benimPuan });
  }

  // Seriler
  let enUzunGalibiyet = 0, enUzunMaglubiyet = 0, g = 0, k = 0;
  for (const m of maclar) {
    if (m.sonuc === "G") { g++; k = 0; } else if (m.sonuc === "M") { k++; g = 0; } else { g = 0; k = 0; }
    enUzunGalibiyet = Math.max(enUzunGalibiyet, g);
    enUzunMaglubiyet = Math.max(enUzunMaglubiyet, k);
  }
  // Kayıptan sonraki maçta skor (tilt göstergesi)
  const kayiptanSonra = bos(), galibiyettenSonra = bos();
  for (let i = 1; i < maclar.length; i++) {
    const onceki = maclar[i - 1], su = maclar[i];
    if (su.tarih - onceki.tarih > 60 * 60 * 1000) continue; // aynı oturum sayılmaz
    if (onceki.sonuc === "M") ekle(kayiptanSonra, su);
    if (onceki.sonuc === "G") ekle(galibiyettenSonra, su);
  }

  const zamanliMaclar = maclar.filter((m) => m.zamanSinifi !== "daily" && m.benimSaat.length);
  const sikisik = zamanliMaclar.filter(zamanSikintisi);
  const sikisikSkor = bos(); sikisik.forEach((m) => ekle(sikisikSkor, m));
  const sureylekaybedilen = maclar.filter((m) => m.sonuc === "M" && m.neden === "timeout").length;

  const dogrulukluMaclar = maclar.filter((m) => m.dogruluk != null);

  return {
    genel, renk, zamanSiniflari, nedenler,
    acilisBeyaz, acilisSiyah, varyantlar, ilkHamleler, siyahCevaplar,
    rakipler, puanFarki, gunler, saatler, uzunluklar, puanGecmisi,
    enUzunGalibiyet, enUzunMaglubiyet, kayiptanSonra, galibiyettenSonra,
    zaman: { analizEdilen: zamanliMaclar.length, sikisik: sikisik.length, sikisikSkor, sureylekaybedilen },
    dogruluk: {
      sayi: dogrulukluMaclar.length,
      ortalama: ortalama(dogrulukluMaclar.map((m) => m.dogruluk)),
      rakipOrtalama: ortalama(dogrulukluMaclar.map((m) => m.rakipDogruluk)),
      kazanilan: ortalama(dogrulukluMaclar.filter((m) => m.sonuc === "G").map((m) => m.dogruluk)),
      kaybedilen: ortalama(dogrulukluMaclar.filter((m) => m.sonuc === "M").map((m) => m.dogruluk)),
    },
    ortalamaHamle: ortalama(maclar.map((m) => m.hamleSayisi)),
    ilkTarih: maclar[0]?.tarih || null,
    sonTarih: maclar[maclar.length - 1]?.tarih || null,
  };
}

// Kısa, okunabilir öneriler üretir.
export function oneriler(o, enAz = 5) {
  const cikti = [];
  const yuzde = (x) => Math.round(x) + "%";
  const iyi = (liste) => liste.filter((g) => g.toplam >= enAz).sort((a, b) => skor(b) - skor(a));

  const b = skor(o.renk.beyaz), s = skor(o.renk.siyah);
  if (o.renk.beyaz.toplam >= enAz && o.renk.siyah.toplam >= enAz && Math.abs(b - s) >= 8) {
    cikti.push(b > s
      ? `Siyahla belirgin şekilde daha zayıfsın (skor ${yuzde(s)}, beyazla ${yuzde(b)}). Siyah açılış repertuvarına öncelik verebilirsin.`
      : `Beyazla siyaha göre daha zayıfsın (skor ${yuzde(b)}, siyahla ${yuzde(s)}). Beyaz açılışlarını gözden geçirmek iyi olur.`);
  }
  for (const [liste, renk] of [[o.acilisBeyaz, "beyazla"], [o.acilisSiyah, "siyahla"]]) {
    const sirali = iyi(liste);
    if (sirali.length >= 2) {
      const en = sirali[0], kotu = sirali[sirali.length - 1];
      if (skor(en) - skor(kotu) >= 15) {
        cikti.push(`${renk[0].toUpperCase() + renk.slice(1)} en iyi açılışın ${en.ad} (skor ${yuzde(skor(en))}, ${en.toplam} maç); en zor olanı ${kotu.ad} (skor ${yuzde(skor(kotu))}, ${kotu.toplam} maç).`);
      }
    }
  }
  const kayiplar = o.genel.M;
  if (kayiplar >= enAz) {
    const sure = o.nedenler.kaybetme.find((n) => n.ad === "timeout");
    if (sure && sure.toplam / kayiplar >= 0.25) {
      cikti.push(`Kayıplarının ${yuzde((sure.toplam / kayiplar) * 100)} kadarı süre bitmesinden. Hamle başına daha az süre harcamak ya da bir üst zaman kontrolünde oynamak puan kazandırabilir.`);
    }
    const mat = o.nedenler.kaybetme.find((n) => n.ad === "checkmated");
    if (mat && mat.toplam / kayiplar >= 0.3) {
      cikti.push(`Kayıplarının ${yuzde((mat.toplam / kayiplar) * 100)} kadarı mat ile bitiyor. Şah güvenliğine ve rakibin tehditlerine daha çok dikkat etmek işe yarar.`);
    }
  }
  if (o.kayiptanSonra.toplam >= enAz && o.galibiyettenSonra.toplam >= enAz) {
    const ks = skor(o.kayiptanSonra), gs = skor(o.galibiyettenSonra);
    if (gs - ks >= 10) {
      cikti.push(`Bir kayıptan hemen sonraki maçta skorun ${yuzde(ks)}, galibiyetten sonra ${yuzde(gs)}. Kayıptan sonra kısa bir mola vermek işe yarayabilir.`);
    }
  }
  const saat = iyi(o.saatler);
  if (saat.length >= 2 && skor(saat[0]) - skor(saat[saat.length - 1]) >= 12) {
    cikti.push(`En iyi oynadığın zaman dilimi ${saat[0].ad} (skor ${yuzde(skor(saat[0]))}); en zayıfı ${saat[saat.length - 1].ad} (skor ${yuzde(skor(saat[saat.length - 1]))}).`);
  }
  if (o.zaman.analizEdilen >= enAz && o.zaman.sikisik / o.zaman.analizEdilen >= 0.3) {
    cikti.push(`Maçlarının ${yuzde((o.zaman.sikisik / o.zaman.analizEdilen) * 100)} kadarında saatin başlangıç süresinin %10'unun altına düşüyor. Açılışta daha hızlı oynamak bu sıkışmayı azaltır.`);
  }
  if (!cikti.length) cikti.push("Belirgin bir zayıf nokta çıkmadı. Daha fazla maç seçersen öneriler netleşir.");
  return cikti;
}
