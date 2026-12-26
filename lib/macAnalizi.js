// Bir maçı motorla hamle hamle değerlendirir. Motorun kendisi dışarıdan verilir:
//   motor.degerlendir(fen, derinlik) -> Promise<{ cp: number|null, mat: number|null, enIyi: "e2e4" }>
// Puanlar sırası gelen taraf açısındandır (UCI standardı).
import { Chess } from "./chess.js";

export const SINIF = {
  enIyi: { ad: "En iyi", isaret: "★", renk: "#5c8bb0" },
  iyi: { ad: "İyi", isaret: "✓", renk: "#81b64c" },
  belirsiz: { ad: "Belirsizlik", isaret: "?!", renk: "#f7c631" },
  hata: { ad: "Hata", isaret: "?", renk: "#ffa459" },
  buyukHata: { ad: "Büyük hata", isaret: "??", renk: "#fa412d" },
  kitap: { ad: "Kitap", isaret: "📖", renk: "#a88865" },
};

// Santipiyonu kazanma yüzdesine çevirir (Lichess'in kullandığı formül).
export function kazanmaYuzdesi(cp) {
  const c = Math.max(-1000, Math.min(1000, cp));
  return 50 + 50 * (2 / (1 + Math.exp(-0.00368208 * c)) - 1);
}

// Mat puanını büyük bir santipiyon değerine çevirir.
export function puanCp(p) {
  if (p.mat != null) return p.mat > 0 ? 10000 - p.mat * 10 : -10000 - p.mat * 10;
  return p.cp ?? 0;
}

// Hamle doğruluğu (Lichess formülü), 0-100.
export function hamleDogrulugu(oncekiKazanma, sonrakiKazanma) {
  const fark = Math.max(0, oncekiKazanma - sonrakiKazanma);
  const d = 103.1668 * Math.exp(-0.04354 * fark) - 3.1669;
  return Math.max(0, Math.min(100, d));
}

function evre(oyun, hamleNo) {
  const tahta = oyun.board().flat().filter(Boolean);
  const deger = { q: 9, r: 5, b: 3, n: 3, p: 0, k: 0 };
  const agir = tahta.reduce((t, p) => t + deger[p.type], 0);
  if (agir <= 26) return "oyunsonu";
  if (hamleNo <= 12) return "acilis";
  return "ortaoyun";
}

export const EVRE_ADI = { acilis: "Açılış", ortaoyun: "Orta oyun", oyunsonu: "Oyun sonu" };

function siniflandir(kayip, oynanan, enIyi, yarimHamle, kitapSiniri) {
  if (oynanan === enIyi) return yarimHamle < kitapSiniri ? "kitap" : "enIyi";
  if (kayip >= 20) return "buyukHata";
  if (kayip >= 10) return "hata";
  if (kayip >= 5) return "belirsiz";
  return yarimHamle < kitapSiniri && kayip < 2 ? "kitap" : "iyi";
}

// pgn: tam PGN; renk: "beyaz" | "siyah" (kullanıcının rengi)
export async function maciAnalizEt(pgn, renk, motor, { derinlik = 12, kitapSiniri = 8, ilerleme } = {}) {
  const oyun = new Chess();
  oyun.loadPgn(pgn);
  const gecmis = oyun.history({ verbose: true });
  const tekrar = new Chess();
  const baslangic = oyun.getHeaders?.().FEN;
  if (baslangic) tekrar.load(baslangic);

  // Her pozisyonu bir kez değerlendir (n hamle -> n+1 pozisyon)
  const fenler = [tekrar.fen()];
  const durumlar = [];
  for (const h of gecmis) {
    tekrar.move(h.san);
    fenler.push(tekrar.fen());
    durumlar.push({ mat: tekrar.isCheckmate(), pat: tekrar.isDraw() || tekrar.isStalemate() });
  }

  const puanlar = []; // beyaz açısından cp
  const enIyiler = [];
  for (let i = 0; i < fenler.length; i++) {
    const siraBeyaz = fenler[i].split(" ")[1] === "w";
    if (i > 0 && durumlar[i - 1].mat) {
      puanlar.push(siraBeyaz ? -10000 : 10000);
      enIyiler.push(null);
    } else if (i > 0 && durumlar[i - 1].pat) {
      puanlar.push(0);
      enIyiler.push(null);
    } else {
      const s = await motor.degerlendir(fenler[i], derinlik);
      const cp = puanCp(s);
      puanlar.push(siraBeyaz ? cp : -cp);
      enIyiler.push(s.enIyi || null);
    }
    if (ilerleme) ilerleme(i + 1, fenler.length);
  }

  const benimBeyaz = renk === "beyaz";
  const hamleler = [];
  const konum = new Chess();
  if (baslangic) konum.load(baslangic);
  for (let i = 0; i < gecmis.length; i++) {
    const h = gecmis[i];
    const beyazOynadi = h.color === "w";
    const isaret = beyazOynadi ? 1 : -1;
    const onceki = kazanmaYuzdesi(isaret * puanlar[i]);
    const sonraki = kazanmaYuzdesi(isaret * puanlar[i + 1]);
    const kayip = Math.max(0, onceki - sonraki);
    const oynanan = h.from + h.to + (h.promotion || "");
    const enIyiUci = enIyiler[i];
    let enIyiSan = null;
    if (enIyiUci) {
      try {
        const deneme = new Chess(fenler[i]);
        const m = deneme.move({ from: enIyiUci.slice(0, 2), to: enIyiUci.slice(2, 4), promotion: enIyiUci[4] });
        enIyiSan = m ? m.san : null;
      } catch { enIyiSan = null; }
    }
    const ev = evre(konum, Math.floor(i / 2) + 1);
    konum.move(h.san);
    const sinif = siniflandir(kayip, oynanan, enIyiUci, i, kitapSiniri);
    hamleler.push({
      no: Math.floor(i / 2) + 1,
      yarimHamle: i,
      san: h.san,
      renk: beyazOynadi ? "beyaz" : "siyah",
      benim: beyazOynadi === benimBeyaz,
      oncekiFen: fenler[i],
      fen: fenler[i + 1],
      puan: puanlar[i + 1],
      kayip,
      dogruluk: hamleDogrulugu(onceki, sonraki),
      sinif,
      enIyiSan,
      enIyiUci,
      evre: ev,
      kitlenmis: onceki > 70 && sonraki < 50, // kazanılan pozisyon kaçtı
    });
  }

  const ozetle = (benim) => {
    const liste = hamleler.filter((h) => h.benim === benim);
    const sayac = { kitap: 0, enIyi: 0, iyi: 0, belirsiz: 0, hata: 0, buyukHata: 0 };
    liste.forEach((h) => sayac[h.sinif]++);
    const evreler = {};
    for (const e of ["acilis", "ortaoyun", "oyunsonu"]) {
      const l = liste.filter((h) => h.evre === e);
      evreler[e] = {
        hamle: l.length,
        dogruluk: l.length ? l.reduce((t, h) => t + h.dogruluk, 0) / l.length : null,
        hata: l.filter((h) => h.sinif === "hata" || h.sinif === "buyukHata").length,
      };
    }
    // Ağırlıklı ortalama yerine harmonik + aritmetik karışımı (sert hataları daha çok cezalandırır)
    const d = liste.map((h) => Math.max(1, h.dogruluk));
    const aritmetik = d.length ? d.reduce((a, b) => a + b, 0) / d.length : 0;
    const harmonik = d.length ? d.length / d.reduce((a, b) => a + 1 / b, 0) : 0;
    return { dogruluk: (aritmetik + harmonik) / 2, sayac, evreler, kacanFirsat: liste.filter((h) => h.kitlenmis).length };
  };

  return {
    hamleler,
    puanlar,
    benim: ozetle(true),
    rakip: ozetle(false),
    kritikler: hamleler
      .filter((h) => h.benim && (h.sinif === "hata" || h.sinif === "buyukHata"))
      .sort((a, b) => b.kayip - a.kayip),
  };
}
