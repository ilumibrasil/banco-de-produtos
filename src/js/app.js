/* Parser da planilha -> catálogo normalizado.
   Recebe as abas como matrizes (linhas x colunas) e detecta colunas pelos cabeçalhos,
   não por posição fixa. Usado na geração inicial e na importação de novas planilhas. */
(function (root) {
  function norm(s) {
    return String(s == null ? "" : s)
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .toLowerCase()
      .trim();
  }
  function cstr(v) {
    return v == null ? "" : String(v).trim();
  }
  function isUrl(s) {
    return /^https?:\/\//i.test(s);
  }
  function clean(v) {
    return typeof v === "number" ? +v.toPrecision(10) : v;
  }
  function cap(s) {
    return String(s)
      .toLowerCase()
      .replace(/(^|[\s(])([a-zà-ú])/g, function (m, a, b) {
        return a + b.toUpperCase();
      });
  }
  function tipoLabel(w) {
    return w.length <= 3 ? w.toUpperCase() : w.charAt(0).toUpperCase() + w.slice(1).toLowerCase();
  }
  function findHeader(aoa, test) {
    for (var r = 0; r < Math.min(aoa.length, 15); r++) {
      var row = (aoa[r] || []).map(norm);
      if (test(row)) return r;
    }
    return -1;
  }
  function certState(v) {
    var s = cstr(v);
    if (!s) return { cs: null };
    if (isUrl(s)) return { cs: "link", ce: s };
    var n = norm(s);
    if (/nao obrigatori/.test(n)) return { cs: "nao-obrigatoria", ct: s };
    if (/nao encontrad/.test(n)) return { cs: "nao-encontrado", ct: s };
    return { cs: "texto", ct: s };
  }

  function parseImages(aoa) {
    var h = findHeader(aoa, function (row) {
      return (
        row.some(function (x) {
          return /^cod/.test(x);
        }) &&
        row.some(function (x) {
          return /link.*imagem/.test(x);
        })
      );
    });
    if (h < 0) return null;
    var hdr = aoa[h].map(norm),
      raw = aoa[h];
    var ci = {
      cod: hdr.findIndex(function (x) {
        return /^cod/.test(x);
      }),
      fam: hdr.findIndex(function (x) {
        return /^(familia|linha)/.test(x);
      }),
      img: hdr.findIndex(function (x) {
        return /link.*imagem/.test(x);
      }),
      cert: hdr.findIndex(function (x) {
        return /link.*certificado/.test(x);
      }),
      ficha: hdr.findIndex(function (x) {
        return /ficha/.test(x);
      }),
    };
    var used = {};
    Object.keys(ci).forEach(function (k) {
      if (ci[k] >= 0) used[ci[k]] = 1;
    });
    var extras = [];
    hdr.forEach(function (x, c) {
      if (!used[c] && x && !/^imagens?$/.test(x)) extras.push({ c: c, l: cstr(raw[c]) });
    });
    var map = {},
      dups = [],
      total = 0;
    for (var r = h + 1; r < aoa.length; r++) {
      var row = aoa[r] || [];
      var code = cstr(row[ci.cod]);
      if (!code) continue;
      total++;
      var rec = {
        f: ci.fam >= 0 ? cstr(row[ci.fam]) || null : null,
        i: ci.img >= 0 && isUrl(cstr(row[ci.img])) ? cstr(row[ci.img]) : null,
        fi: ci.ficha >= 0 && isUrl(cstr(row[ci.ficha])) ? cstr(row[ci.ficha]) : null,
        ex: extras
          .map(function (e) {
            return [e.l, cstr(row[e.c])];
          })
          .filter(function (e) {
            return e[1];
          }),
      };
      var cs = ci.cert >= 0 ? certState(row[ci.cert]) : { cs: null };
      Object.keys(cs).forEach(function (k) {
        rec[k] = cs[k];
      });
      if (map[code]) {
        dups.push(code);
        var o = map[code];
        Object.keys(rec).forEach(function (k) {
          if ((o[k] == null || (Array.isArray(o[k]) && !o[k].length)) && rec[k] != null) o[k] = rec[k];
        });
      } else map[code] = rec;
    }
    return { map: map, dups: dups, total: total };
  }

  function parseData(aoa) {
    var h = findHeader(aoa, function (row) {
      return (
        row.indexOf("codigo") >= 0 &&
        row.some(function (x) {
          return /^descri/.test(x);
        })
      );
    });
    if (h < 0) return null;
    var top = aoa[h],
      r = h + 1,
      sub = null,
      unitRow = null;
    var strs = function (row) {
      return (row || []).filter(function (v) {
        return typeof v === "string" && v.trim();
      });
    };
    var r1 = aoa[r] || [];
    if (!cstr(r1[0]) && strs(r1).length >= 3) {
      sub = r1;
      r++;
    }
    var r2 = aoa[r] || [];
    if (
      !cstr(r2[0]) &&
      strs(r2).some(function (v) {
        return /^\(.+\)$/.test(v.trim());
      })
    ) {
      unitRow = r2;
      r++;
    }
    var ncol = top.length;
    aoa.slice(h, r).forEach(function (row) {
      ncol = Math.max(ncol, row.length);
    });
    var core = { cod: -1, desc: -1, sit: -1, un: -1 };
    var fields = [],
      fieldCol = [],
      group = null,
      curUnit = null,
      lastGroupKey = null;
    for (var c = 0; c < ncol; c++) {
      var t = cstr(top[c]),
        tn = norm(t);
      if (tn === "codigo") {
        core.cod = c;
        group = null;
        continue;
      }
      if (/^descri/.test(tn)) {
        core.desc = c;
        group = null;
        continue;
      }
      if (/^situac/.test(tn)) {
        core.sit = c;
        group = null;
        continue;
      }
      if (/^unidade/.test(tn)) {
        core.un = c;
        group = null;
        continue;
      }
      if (t) {
        group = t;
        curUnit = null;
      }
      var s = sub ? cstr(sub[c]) : "";
      var label, g;
      if (sub && s) {
        label = s;
        g = group;
      } else if (t) {
        label = t;
        g = sub ? "Outras informações" : null;
        if (sub) group = null;
      } else continue;
      if (unitRow && cstr(unitRow[c])) curUnit = cstr(unitRow[c]);
      var dim = /^(comp|larg|alt|diam)/.test(norm(label));
      var unit = dim ? curUnit : null;
      if (!dim && !/^\(/.test(cstr(unitRow && unitRow[c]))) {
        /* curUnit continua só para dimensões contíguas */
      }
      var kind = /cod.*barra/.test(norm(label)) ? "barcode" : "num";
      fields.push({ g: g ? cap(g) : null, l: label, u: unit, k: kind });
      fieldCol.push(c);
    }
    return { start: r, core: core, fields: fields, fieldCol: fieldCol };
  }

  function build(sheets, opts) {
    opts = opts || {};
    var imgs = null,
      data = null,
      dataAoa = null,
      names = Object.keys(sheets);
    names.forEach(function (n) {
      if (!imgs) {
        var a = parseImages(sheets[n]);
        if (a) imgs = a;
      }
      if (!data) {
        var d = parseData(sheets[n]);
        if (d) {
          data = d;
          dataAoa = sheets[n];
        }
      }
    });
    if (!data) throw new Error("Não encontrei a aba de produtos (precisa das colunas CÓDIGO e DESCRIÇÃO).");
    var fields = data.fields.slice();
    var extraIdx = {};
    var prods = [],
      seen = {},
      dupData = [];
    for (var r = data.start; r < dataAoa.length; r++) {
      var row = dataAoa[r] || [];
      var code = cstr(row[data.core.cod]),
        name = cstr(row[data.core.desc]);
      if (!code && !name) continue;
      if (!code) continue;
      if (seen[code]) {
        dupData.push(code);
        continue;
      }
      seen[code] = 1;
      var p = {
        c: code,
        n: name,
        s: data.core.sit >= 0 ? cstr(row[data.core.sit]) || null : null,
        u: data.core.un >= 0 ? cstr(row[data.core.un]) || null : null,
        f: null,
        t: null,
        i: null,
        cs: null,
        sp: [],
      };
      for (var k = 0; k < data.fieldCol.length; k++) {
        var v = row[data.fieldCol[k]];
        if (v == null) continue;
        if (typeof v === "string") {
          v = v.trim();
          if (!v) continue;
        } else if (typeof v === "number") {
          if (v === 0) continue;
          v = clean(v);
        }
        p.sp.push([k, v]);
      }
      var im = imgs && imgs.map[code];
      if (im) {
        p.f = im.f || null;
        p.i = im.i || null;
        p.fi = im.fi || null;
        if (im.cs) {
          p.cs = im.cs;
          if (im.ce) p.ce = im.ce;
          if (im.ct) p.ct = im.ct;
        }
        (im.ex || []).forEach(function (e) {
          var key = "Outras informações|" + e[0];
          if (extraIdx[key] == null) {
            extraIdx[key] = fields.length;
            fields.push({ g: "Outras informações", l: e[0], u: null, k: "txt" });
          }
          p.sp.push([extraIdx[key], e[1]]);
        });
      }
      prods.push(p);
    }
    // Tipo derivado da primeira palavra do nome (apenas agrupamento para navegar)
    var cnt = {};
    prods.forEach(function (p) {
      var w = (p.n.split(/\s+/)[0] || "").replace(/[^A-Za-zÀ-ú]/g, "");
      p._w = /^[A-Za-zÀ-ú]{2,}$/.test(p.n.split(/\s+/)[0] || "") ? w.toUpperCase() : "";
      if (p._w) cnt[p._w] = (cnt[p._w] || 0) + 1;
    });
    prods.forEach(function (p) {
      p.t = p._w && cnt[p._w] >= 3 ? tipoLabel(p._w) : "Outros";
      delete p._w;
    });
    var codes = {};
    prods.forEach(function (p) {
      codes[p.c] = 1;
    });
    var imgSemCad = imgs
      ? Object.keys(imgs.map).filter(function (c) {
          return !codes[c];
        })
      : [];
    var fam = {};
    prods.forEach(function (p) {
      if (p.f) fam[p.f] = (fam[p.f] || 0) + 1;
    });
    return {
      meta: { geradoEm: new Date().toISOString(), fonte: opts.fonte || null, total: prods.length },
      fields: fields,
      produtos: prods,
      relatorio: {
        produtos: prods.length,
        comImagem: prods.filter(function (p) {
          return p.i;
        }).length,
        comCertificado: prods.filter(function (p) {
          return p.cs === "link";
        }).length,
        certNaoObrigatoria: prods.filter(function (p) {
          return p.cs === "nao-obrigatoria";
        }).length,
        certNaoEncontrado: prods.filter(function (p) {
          return p.cs === "nao-encontrado";
        }).length,
        semFamilia: prods.filter(function (p) {
          return !p.f;
        }).length,
        familias: fam,
        imagemSemCadastro: imgSemCad,
        duplicadosImagens: imgs ? imgs.dups : [],
        duplicadosProdutos: dupData,
        abaImagens: !!imgs,
      },
    };
  }
  root.BPParser = { build: build, norm: norm };
})(typeof window !== "undefined" ? window : globalThis);
(function () {
  "use strict";
  /* ===================== Página (fonte canônica usada ao republicar) ===================== */
  var LOGO =
    "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAeAAAAB0CAYAAABdVOF0AAAhO0lEQVR42u2deZCd1Znen+ec797u1oZ2DXgBY8BYMgYbm8Vbg62FOF7iJLenYmeS8hSDbBDmD2ZqUk5lbt8a10zFY2IDAodkxpNKqlyZvjUZ22MYtGDcYGNjEHiRxGqwxhgJSa2WhKTue+93zpM/vq8bYQxI6LuL6Penorq4iL7fcs77nPc857yHi29Z/b/huAYxTgJw6AZChOcAo4b3XLPpVoxUPIbqoeBvIQAtXr96Azwv6Nr9EkKEAxCj57/d9/mNP0Gl4lEv/H57nyocaojLvr7mjBDjdwUspJCCYOcvhhFEH4Ste6/ZuLKnnlPeHxatX7WWJfclpPEwAN+lqwnwfg5T/fGedRv+V4F9deqda/H61f8PHh9A0ATYpZh03M/EzVKq/zO2buP1XezP089w0fo136DHxxG72laO7xk6NxtB6/eu21hDtepQq8UCNYYgtOiW1d+Ew0p2tW1NxRr3nxMBi13ZL1VDANmd64kC+xLEyebctmu9w+91/X59ds8+xDJmNFUANcQmPRK+gYmbjyB0Q34hgWUPTYY9Pfu4qLnsKy1W2lwE16XGGyX2JwyHJ9rWVwUuc31+iSZSwLH3m7EEJh5K09W44ZIBXF+fmBrwdziRAQgt+6tVs1PFDzJJFqulxV2Lc8erAf0J4pHGKe3tQljCvqS7bUsASw6h2ZqTgIqIEqQIdW20GRDlIaoDNx+6er+EIDAbNVMwpkjz9zL1fDrdKyKiHKjenYkQhCjlzyrp4ntK2tpXqZDfZxYXeh1CaqSEdNaCgblvHQe2ololarXO9u/hKoGaWrP9eU7xrWqErCfppAgzAVGeYGzz98QeaFtZrBGnOzGP+qcbI8hOfje7er+a7rKE8dL3ko3i2cXv50nxnNC16+zEd3O6j/AkSN8EAoqu3/crDecC2IoV27tw3d93AKKLcQ37E2qyFQD6k6L3d1oDutu2pu/VwTAMwzjx2Qk6uBSf6N5FXBbz8P4O2PD+pCCxR2AYhnHCOQ0RI+DwXqwfnIOh+iF00gcWCNbi6V8dnH9Yeg9asVszScZxYBmwYRjGCQsgqVSQ+OZFrv8NAIBqtXMCOJx910SpdCESf4bSKIAW302ADcMwZkQGHFyfn8VUFwBAZ33g7zsASB0vZeIAKNpLMQE2DMOYWRHV4/cBAJXlHVx+nPm/jHinTTyfPJgHbBiGUVQWHARBK0697WOzdrJ2BJ3wgXP/d/atq5Yi4kNqBdj0s2XAhmEYM4fcB4bwxslW6y0AOuMD5/5vOcWFruyXIZVsAZYJsGEYxszKgGMM7E9m+RgvAdAhHzjzf32id8E5mf9rAmwYhjFjdRgOHwUAbOuED5z5v5J7j2W+JxfmARuGYRSbBQPi2984csnAM0O19taFrsKhVosLb7zijVQYVNP8X8uADcMwZiIilUbB8S2N/XPflolkG33gFZWspGEZ72Q5WYioaFmwCbBhGMYMzYAV2e/7Q1MfyESyjT7wtt3Z71Z4Nxyyw0wME2DDMIyZmwkLBD+UiWQ7feDRCIGI+ABOinMHDRNgwzCM9mbBgLAcN17Rlx8sX7w4VqsONcRl/33wdIAXqxUAmv9rAmwYhjFzFZhqRdHznIU+XAAAGKkUH2vzqe0Yy+cg4XwECTD/1wTYMAxjJufAUmR/UqL4wfZ/nT5g9Z9NgA3DMAzkeWgUwHghgHb4wESlHjFS8RI+PP2dhgmwYRjGjJfgIFB851l3XNGHWq3Y6eFqlSB0ytjBN0lcrlaE7f81ATYMwzBApzRGlNw540/H9wFQoT5w7v8mgW91JbcAIZr/awJsGIZh5ET2+QTCxe0Tx/hRJB4AzP81ATYMwzAAABIRBBDnAxC21YvxgQlgqB5x24UlEh+CBKt+ZQJsGIZhTAslqSAg6qIl6wfnoIZi9gP/WdUB0IJ00e8h6kylEVBbinBYVS0TYMMwjLarZXviaxqiK7kzgvouBVDMfuDc/3XencOyX4gY21T/2SprmQAbhmG0L0uFoAkh7s/PLCo26xOEknd08fzCLz3EChJX/DVPXbriHkjBGokJsGEYRsEKAzEhID4L4RGWPMCCDzPIDyIkeAkAoFKPJ/wbK/V44W1XlQRcnO01bkv6HgncA1tZbQJsGIbRRoIj7ocEqHDBIdIAiJfOu2H1QhA6oe+ogiD0y9YTp0F6c1v8XwdAOiS4bXC2t9gE2DAMoz1ZMCgORITvxGY4AucKFmA6pRIcTk1mIauKVT8BHzg//9c7f74rJwsRCvd/I0oeArY5x60s2RYnE2DDMIz26C9EJWy5Zwg+lU1Jo+hp6MD+hC6NK4q7cH4SnlO3UOADkegJOvxQqXbBE3bGsAmwYRhGezJgoNQ/242J2o7EA0SxC48kIgoiVwI4MR94qB4wUvEE3tE2/1cAonsIPpg+mAAbhmG0NQd2rf1qkLwLMQJSsXGRJFIBwMVLv/bhZa/ZB65m8Xrp3n2nSzinLf4v6dQMQQ4PifTWPkyADcMw2gjjkf7Yj2a8W4202YaFR1SIonOLQtln09CvxQfO/d+QuvexvzQfIYZiM2BFlj2R6qdjV294jOAsK8VhAmwYhtFG/YX6mZZmn9L6NSL+mb7wvbUEENjv6QIzAd62+7ULp+NlbdkbJAjZGrQtACAhMQE2ATYMw2gbkpCyr7Tjs6OTcngApTYcbp/XhRb1KQDE8Ojx+8yVekS16ggtb2f9Z5EPW6swATYMw+hECiwkkQDAqO8hbYe40SmNEPCuRTevPPW4feBq1YHQwoX3nivyPLWyVV3FqgGdJluNAN6XK7HlvybAhmEYbSZ1yqTYPaBW2gTpUOQWHwKIEj3nwfNcAMfnA0/Vf3bufa4/mVN8/WdFlDwlbDlt99xHs2uOtv/XBNgwDKPNOXAuwEHuaYE74B2Agn1gKbIvcU7uPScQsd/TltrPU/k0sX17rd60FmECbBiG0RnKTQHAvuvuPAhptC0VoAgiCFH6BKpVh6H6sfvAlXpEpeIBdwGk4r1fghDgiB9YYzABNgzD6AqK8V6kofj4KFIhAsC5i0/78bI883x1Mc3938UfOng+yPPVCgIK3Sol0Dk10+cbLW8CbAJsGIbRHbxzP1czqvD4SABBoseCGHDs+4Fz/5cuXsL+pB9C8ft/Sw4Sth7cN7ED1arpggmwYRhGF4LiPDwh6AkmDih2GjrfD1xyDBo85v+rPp1An59X6ip2CloAHAXiEdRGU6zYnlgrMAE2DMPoLHcPJs/9h02HQd6e7Qcu+iQgOaQRJC4/Zh+4Xg+4ezBRjBdDKH6LFEFEkc5tAABss2ZgAmwYhtFpHj/EPN18OKvfrLb4wILOWrbsvsV5BvrygjpS8QCwcNvsC0m3XM0AoMD9v4LgnFMjHQ9RPwIAnPaU7f81ATYMw+gwC86MABDIn6mZxrbsB04lerc0UNl2pGPwgYnWBez3JUgh/y1FKXBk4iDgifHdjZ0AgGfnmACbABuGYXSYbcsFAItTPAZga+YDq9j9wERgn6eC+0gmwK9+PQDf27a6zA4guR210RQjFY8VS02ATYANwzA6zHBNqA4mT153ZwPCJiSFH8yAzAcWHPReCET9ZXxggajV4rK/WjUb0IcQ2lMiEy0B1MirDgYME2DDMIy2kmeAkdiKNGbn+Raqv6RiRATPOeWb/3L+tNj+NvnUdHNufCeAM5VGFe7/ejK2wj7XDA8BAJbXLfs1ATYMw+gS23IRou6PzdBqgw9MhBhdyS3z482PHC22v+tvJ4Hnuv7EQ4pog/8Lxyd2D5y1DwBQswMITYANwzC6RS5C+3a//zGSD7FEFOwDA2BE2cORl73KQEASV7ZPAQgH3I+1/6OF6mACmACbABuGYXQPYaTiUatFSj+Cb5cPHAHkFbGy/cA86gqIGuLCG6+YB+iDWQlLFlyZi07NgBDx3eyDy+z0IxNgwzCMXlFi/iJb/MSiFz/l+4Fx3py/uWJJ/mUvMDUl3R/eDrpT8zOKi701RyqN4+hzj0yl/oYJsGEYRnep1CMA+LLujs30EFzBPjByH7jsF/U10isAAMOD/iV/q4W3s88nhe//Ve7/ktv3nT2xCwDN/zUBNgzD6D7MxOi5qzY9DeFhegeoDT6wJyheBADYftT+26FsAOCkf5VfT+EJOBwBF+/B5aMpqoMe5v+aABuGYfRGFpyVgRT5cyQEyGI9UskhREg8D3jRfmAC0LwbVi8U3SVKBYhFx2qPZkAMGH2J+BsmwIZhGF1l+e4874xbEFR8vCSplgDpwvnrL38zgOzs35HM/03m6GwQCxEKXxslkIxpPIgyMv93pG4LsEyADcMweoTh0QAADfL22AxjbIcPrBhdXzKnpNKHAWRn/27LhJ+pe5cbSLL6zyzY/y07kHpwfMGC30AgnE0/mwAbhmH0CrkPfPjqTbsBbEPC4n3grBoVIvGOF4T/+yH7+vhJhHbdGwHwbgzVA4YHvcmvCbBhGEZvkfvAFLYi8cX7wAQQBUKXoAKPSj2C1LwbVi+EeB7asf8XdGgF0LkHsqzb/F8TYMMwjF4j94EpfR/NgMLPBwadWhES37to5eqzp7Lu/nJ4G4ilCm2wZh0Y03A49SHzf7dZ/WcTYMMwjF6jlvnASbl5d2zG3fDOFVwVi5Ai+1xJKS6a+jA4/34OJCUAacH+b2DZg3DfG79q069RhbP9vybAhmEYPcvOq0bH4PE4HQEWvR8YWVGMmPvA1aqjsAoBgMTi74YSdC9IAYNFLywzTIANwzCKyRlRqXgQgvAAEg+oYB8YcmhFEFqN6mCyZMn2WZDejhjbUQLTIY2MDlsBmP9rAmwYhtHDVHLpQrxLjTTbtFOwKCqNoOf5yxaV3xSwfwUSnpad/1toDSzBk0rDvmSg9DAA83+7TGKPwDAM45UEOCtSQbW2xBR7WPJLkUqFerNAZMm7VOk7HHC2m1X28VAzLTRGS5HlxMeG7tr72Tt2IbsDE2DLgA3DMHqUXKT2LB3dQ8df0rnifWBJSBwoXhqFCxVim/xfQFKW/Q5b/WcTYGMGUzs6KtCex0mkSUXvh+11RioeQwiMvAuJA1D0/dOhGSDo9wlcrmYA2J7zfwFsAWD+bw9gU9BG1wkDaLCFZlacB0X7Xq+j4TJ7Z8As9zwATJVNnDEDjwT3xEYaIfhC2ypBpRF07sysUwiF9gNBSEikelal+fcDmJ5aNywDNmYiw9n0lzT3eYgTWXm87g7K1cuD0ujmQF1OWiRCEZKOzKi2motVeiTdrqhxJGyPexql4o89BABFljxI/GB8bf2A+b8mwMZMJw8A41fVDwLaT8euXgyyXR/zlowMznnhwx5g2/I8HYoLpkWwe4+JCIJjnAAwc6Yx87a67+AHd1J4oi0+8NTzbVe7ExCkX2SD30FvAcgE2JjpVKsOhAiMZaegdmlULlASIMxtjA8sy66t56bCT+9yBiyAVCqIbmLGtdWRiketFiV8qz0+cDsHEPRqBjjq3uyDy2z62QTYMPLITu7vcoYDRAEOc0uNcHqW3VV6Q4BrtYhKxQt4I+J0ltQV+QVBRKWAO3R0dj6zGqse0GQrAjg5VhELYuIghadLSX92AMNwzaafTYCNGc+K7bmYaBfYVb0jpMCSd87z9B4KngSAUy4/Mg/CoiwD7uJzIiHikFMcz0cHM6et5j6w5B9X1AF4niQuqiISB8g9uHPtd4+gCmf+rwmwYbwQ14Wnun8RFBwRgfN6JrurVxwA9KHxNjrXjupIxzVEoSMIHJpUyAR4eAYF8nzV877r7nyG5M/o2+QDt6NdE4C0Pftg0OK+CbBhvGiU/hhiwVsvXkt/SCMgfAy3XTgLtVpEjyzEitGv4oAvAQjduyYBjpCw7/m9d40fJUozh5FKHjP5LWTHGPT6/QuE10SaKuEd2Ufm/5oAGwYwXYuWpeQxNdL9bTju7bj6g9Ioep61OF3y3hcH3C4xVM8HAfFfZIezq3vXIwgkyPgQaoioVmds/IgB29SIyotl9LIIi94Rik/uc2NZBaya+b8mwIYBYOos0j3PTuwA+MuuT+tJkSVPofUZAEC93s1sy0PA/JvWfACe71YzCuhyMQ4KkLsPwFH+/Qwi94Ennd+qGPfSue5vXn/l9iwkDiK3Ye2WVr6mwATYBNgw8ryqWnWojaYA/hlkd6f1SKdmKsL/x0U3rT4X9S5neoQ847UsJ33Ipp+7955Ip2ZEdHx6xrbW7FhCHll3xy6AD6JEtKdwRuF58IMAbP+vCbBh/BZ5JhXBB3ugRTI/NaZMp/8CQF3J9EYqHkP1sOimVR9m2X1Ck+nUtpduyS/gSAXtT5BmC+Zm6lF2+cI4kpt7PIIKzvk4kU56+duzj0bN/zUBNoyjA1r2w4P3qBliPs3axeBOr2YaWfafXnzTmn+HoXpAdbBzJSoFojISF954xTwk+G8k+/ICHF2sgKXIxIHEY7uf+8CvIBA1zOhgHmLYpkZED/vAgicI7ZgX9TiAacvHMAE2jIzlWSbVdH6bQtjBxBHdLnosUUFColuWrF91AWqjKa66sNQR8R2uEqRcKb3F9ZXOVzOEwk/GeW0ZMERtQK0Wp7LAGUm2MA79jdYWBD1L3wPt9Xe34awAB/jzJ6+7s5GXMDUB7iHsNKSu9o/gMFLx2LzAoVp9HXWMGo4rO6ohQuIBcnzhLaueQsK3IJ0qQdGtjI9EiJElvyAifnvRrWtWj1294bF8aji2JZCNVDxYD0BNi25Z9VWWkn+viVYA2X3fjiDSCAY+YD03W7ew849rexffsvp+JPxU19vrK42cpFEAwPBlHkBqr88E2Mge/xEM1QO6u7imN6gPOQDBAXcA+EhPXBPp1ArRlf2bFbRp8a1rPrN3qJ7V0q0OJqiNhkKEuFp1WLGdGKqHU2/72Kxm2rjRlZMr1Qi9Ib5QpHdOaXjGe/zk6CxwxpKvC5D0I5Kf6kHdFRx9nEgnokcuwKNxJhUuMwE2fncukf1wCvzSoltW7xJUgnjyZ8CCXEKPGHfuXd78T7h8NM3v99XvrZJVnQpyG1wzfIlkf7betMt5RXaIeWTi3xQR71xy66rhPc/NvxG1enNaiHFZzPdW6pjbQBXEigqxbbnygh9YcPNHLm2lza+6/tLFPZP5TgXzxEshbnzu6k27s1XrNVvMAyDK/ZytIPScnSfQO0j6Tb/veypvdTb9bAJs5J2Brs9dAd/r+/iPq8+DJY9wcHIn9iz94vE9j6w4wOzGgacm++buYDk5V600ossFoqdFOIRIchbKyZcXLzvwb+Ita768L9l7J9aOHkGeYEDgK3qj23YzF+uYLYbJVp8tuHnleZ78I4CfY8mXekp8p1qrRAZuPDr7m9Hk+4HdQN99mpx82pX8mUqnFxD2wuxNQOITprh/uv7zDF80ZwJsvFivGmkA+XoalUal0REYf03yPVLxzwzVJ5bcsnIjPM9Fs5d8NTpESJOpWPYXe/HvF6eLtmv9ym84JPenpfQX49x8AKi/ip0wClSrbvEbfnKWGq33gPwEwX/Nfl9SI0DNtNfEN6LkGRvp4+ncWRuyN1K3QM7MBx67svb8optXPwjnzuwpJ0kiohAVN2eDpgqntxsYJsAG0GOBtphgnU3Fndh9OfcNNdKre+75EARItUKESJbccib+K5oM8i23c/H6lfcL3E5gDI6HI9RgdJEuLcXIWQDmge7N1H0XqYlzWU4GmDiokUKTabbSuffaRGTJJbEV/uHAZ7+9H7Oz/cnWeadnAgiPh+AxlJ8P3AsZsODo1UwnJG3JZl+W2/SzCbBhvAJD9QiBp9zkHh13cYvr9xepmQag10SJDgSUhogWBNIjcaexlHyKxKfyQyXgp48OLMGT2Ww6AaQRSgWkIaoV1KPCmwdyuDAZno/03wTAKa/eOOoZQQ+gGQJ6xQcWAE8o1XPlSWb+73BNtgCr97B9wEZvBbN6xT153Z0NJLgZAnt1c8cLQszsUPY0ShOtoIk01WQa1EijmiGqmf+cTMP0f2+FmJUvnP7/e/Mes4pgjiH+w/5r7vw5qlWCtvjqRQNGAGXf92O14uMsOQeo+8+HCCx7ANj83J9sOmzn/5oAG8ZxZMGimu4f1UwfRSkh0POLR5j9oQeQZD/pXvQP6af/e7ZQp9cXMgmOVDMcQUk3AyCGrXm+5BlVq27n2u8eEfALOPbI8YRyCAK925T9u53/awJsGMecBQ+5fdfdeTCSf5lP9trovRvZb1/iEEJ97HObH7Ts92WYWhHu+AAce6P/kC5Ops0Uzceyj+z8XxNgwzhWKvWIatXNndUYiY30XvYlHpIFkU4G8cRRjXQ/G+5LJ0G23v0HxviDOJm2eqJkqHcA8es5Ryby+s92/q8JsGEcK8xOINrx2dHJWNIXlcZmvl3LAkmnst/EO4T4lT3Xb3wSqtIKb7zCYBHA3IHWTyE9jpJjd31gRZYcEPHdZ67/8QSqcNZvTIAN4/jITyAaX7v5B0rDDRwoechKdnZEfMuJ12Trwfkx+Up2FrJlUK84WKzC7fjs6CSER9ltH5ggUoE+/ghAvv/XMAE2jONleDSgWnXoP/KXOtJ6gH0+gWQi3Eb5hXeIaZhg5JVPXndnY1pkjJcnFzkC93S1cJty/7eZTrqE2wHY/l8TYMM4gewCwNiV9z2fevyR0jAO71y2hcdoQwSPLHungD/d84WNP8NIxdvU83E01zLuUSNtdO18YEr0DgQe3/1s6xEAsPdnAmwYr51aLWKk4vd/fuPPkOpqZgUtYm9s93hd5b4p+0s+Hml9Y9+1G2/Oj1202YZjIfeBE/U9joinWOrS+cCCkDiA2ITaaJrZB4YJsGGcCLkfvPfaTf9XzVBlf+JB84MLFd+BJIkT6ehY8/l1EDglKsaxZJ4v7AeO0GNwrjs+MEFEQeLDAOzQDBNgwygqEx5NMVLxe7+w6c/jRPrXHEgS2OHiJ669Qso+n8RG+BkUP43rfzyBYdB83+MkFzsH3tGlQZRA52IjHFZIMwE2/9cE2DAKzIQjqlU3tufStfFI6+84kCSQifAJqG9g2SdKw2Ol2Pzk2LWbn818Xzu27rjJxS4G98PYaB2Bo+9oFkyJCUHFrfu+8L1HANjWMRNgwyh4nD9cE4ZrOqO07w/iZPPvOHtahG20f3xPMmV/ySMN2z14xa51d+8w3/cEGM62apWaYQeAZ5g4gJ30gRnhnUDeC0IYqVhsNwE2jKLjDAQIW9ZuaZ3hx/9Ah1t/y1lJgmwSzkT4WMV3IEnUTB+Ircaa5z6/4VeomPiecLusVt1zf7LpsIjtHfeBJYcIUthqL8ME2DDaGOwoCNyydku6d92mP4wT6Z8zcQ6OtH3Cryi8ghQ4kCSxkd7eQmnNvutGn0Gl4lE38T1hpnzgqJGOLoIWBO+cGun+po/3AgC21W0wagJsGO3MhAEIHLtm458hTf8Q0PPsSzxgU9K/I0MKcCTL3scj6U1ji0/55IGrbx9HFc7EtyByH1jOPxQb6QSc64wPTImJA6CHD1x911MQaD6+CbBhtH/sTwDVwWTPNZv/FsDlCvEn7E+S7Cxhy4ans97sQIsDaoUrx67deF22tQvOAnWB5D6wi/N+Q2AHE3bIB2aEJyT+FABRN//XBNgwOiUxU1uUrt64Je7kKk00vwyilYkO1BOHpHdDeIGUnmR/4pWGDQq4ZO81m/4GlYoHLEsqXgchjFT8nnX1QwAfhO9QXWiJiACkh2AzPybAhtFxhuoB1arbV7vz4N51m/9UcO9XK9zFkiNKPitfKYUZsFArAkjhSfYliaJ2sxE/v3dX42NjX9j4KEam/V4L1O3UYqfvKCgrjtHu9504r8nmHlDfAwAronLykNgjMF431GoRyqbgxobqDwBYuWj9mk+S+CK8u4gl79UMgJQCchDZgQDZoWxXEQSReEfvnBqtg3Ey/HWk+9reazb8GgBQrToM1Wxavp3kPjBD8mhU2iBdX167vE3tTKL3UBp+MXbt5mchK6JycmXAzLdvdPMP2MktJLI/7X6fXT2OTVPZMACMrdvw7b27L7k0KH5UzfTbUDzI/iRhOXHw+arpzCs+mepLK7ve/NoTkv0lz1Li0Aq/0mTrvzL17x5bt/n68Ws2/hojFT89QDl5hhQvxIV2ttOi22st84E5mT5F8QkkTpBi++6CgqME91O0w//txHs4+jvaPXhgh9rWsbU/JIj0KJNw9F07SisqgSdAdeICEvgu3+/rFcHDEwo9MLMyJTYjFY+hWhgH/gnAPy3++sqzw0SzQro1lN7JgdJ8AECIUBAQFXNxyxoHyTyrQPuymFcPgdliHmbX5ejpHZE4QEKcTHcixvuV4u9jn/5xfO3mA9MZ73BN4Em3yjnro0QCx3Y+WcIziz9F/taRin9uqH548frV97Hk3qEWfdvuQ0ggQdIPCh/4UuzIezhKAyT69n5Ph9rWMcRJBDEBcFghHkJUANQtTzgoKGFwjQ7c/MEeuN/XKYwM0Qk42DOXlBWXIEYqDpV63MvNTwD4CwB/sezra85oHUk/7hzeDeE8UGcz8fNQci4PClOinB1uk0315iN1amoGMJdmApxal33sUq3pYPfS30sShIN3oCfh6SBAE2lLCo8ixC0I8YeNcutbh9aO7p3+nSMVj211oVaLqJ2MA7n4vEI8BClFkG9rNAgkFA8ydYVnXhQ2qhk+DSEgRNeO/iZPr4l0VxLCfQAK9X8JthRCJ95DrgExATTR3jlfHVJQp+7p5d9biJ5yTS67ddXSSbpZblYpqhW7MiRgyancaPimtC8fvbNd05iLb1tzaiuijyVvPkm72nhrMt33ue8925NeVBUOKyp8SdUngcu+Nnh68KVLRb6NXqdCPB3SGQCXAZyNxJWyrSWZ1k630qjsp3J9Pp5JTWZJNlz+e91RwhwENUMqaA+hRwA8AvCXkBvdu3fDT1+0ijn3vlGpx5PdA1z6Pz++jGlzoNmhmMRDTY2ftuA3hVcCu/GKvmVlndpoY6xRK7Ac/OSedXfsKvKRANAbb6gMtGYdXNaJ98CSU4wth3Jy4MBnbh9vX9v68LJGWhropt4BQF8rsNXkPpuDNWYuVThg0AGj8WW35FQHk6UL5i2K5dZpUHpalFvmoFNAzRUwn8ISkfMBLKK4ENRsAQMQSiTyKbXfslbESKcoIQKYAHEY4l5Cu0A9J3CXoHEnvxPCkxroe2Lsyu88/9Jrqzqs2M7Xg+gaxkwk87eGe2QlaK0DC3h66X5frwx3YDFFWwUZAC6Lx7VoqQq3fEUl2Tk+PuDhZ7VCOlAK5SSU0RdbqafPppZLIWGatlIPNcIAGmlThxfOSQ/v+NVo81X35Y5UPLbt5nFf28lGp/toO9trtQNbPU/26++kBvSY3v1/luOisufEQq8AAAAASUVORK5CYII=";
  var LOGO_W =
    "data:image/png;base64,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";
  var FONTS_GZ =
      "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",
    FONTS_LEN = "30888,30812,30860",
    FONT_M5,
    FONT_M7,
    FONT_M9;
  function loadPdfFonts() {
    if (FONT_M5) return Promise.resolve();
    var bin = atob(FONTS_GZ),
      u = new Uint8Array(bin.length);
    for (var i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i);
    return new Response(new Blob([u]).stream().pipeThrough(new DecompressionStream("gzip")))
      .arrayBuffer()
      .then(function (buf) {
        var b = new Uint8Array(buf),
          L = String(FONTS_LEN).split(",").map(Number),
          o = 0,
          out = [];
        L.forEach(function (n) {
          var s = "",
            ch = 0x8000;
          for (var j = o; j < o + n; j += ch)
            s += String.fromCharCode.apply(null, b.subarray(j, Math.min(j + ch, o + n)));
          out.push(btoa(s));
          o += n;
        });
        FONT_M5 = out[0];
        FONT_M7 = out[1];
        FONT_M9 = out[2];
      });
  }
  var PAGE_HEAD =
    '<title>Banco de Produtos ILUMI</title><link rel="preconnect" href="https://fonts.googleapis.com"><link rel="preconnect" href="https://fonts.gstatic.com" crossorigin><link href="https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700&family=Open+Sans:wght@400;600;700;800&family=Space+Grotesk:wght@500;600;700&display=swap" rel="stylesheet">';
  var SKEL_OPEN =
    '<!doctype html><html><head><meta charset=utf8><meta name=viewport content="width=device-width,initial-scale=1,viewport-fit=cover"><style>:root{color-scheme:light}</style></head><body>';
  var WA_PAIS = "55";
  /* Gerador de Artes: outro site (repositório gerador-de-arte). O endereço é completo porque o banco
     também abre pelo domínio da ILUMI. ?p=CODIGO já abre com o produto escolhido. */
  var GERADOR_URL = "#/gerador";
  var PESOS = { views: 1, searches: 2, downloads: 3, exports: 4 };

  /* ===================== util ===================== */
  var $ = function (s, r) {
    return (r || document).querySelector(s);
  };
  var $$ = function (s, r) {
    return Array.prototype.slice.call((r || document).querySelectorAll(s));
  };
  var nrm = function (s) {
    return String(s == null ? "" : s)
      .normalize("NFD")
      .replace(/[̀-ͯ]/g, "")
      .toLowerCase()
      .trim();
  };
  var esc = function (s) {
    return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
    });
  };
  var isUrl = function (s) {
    return /^https?:\/\//i.test(String(s || "").trim());
  };
  function store(kind) {
    var s;
    try {
      s = window[kind];
    } catch (e) {
      s = null;
    }
    return {
      get: function (k, d) {
        try {
          var v = s && s.getItem(k);
          return v ? JSON.parse(v) : d;
        } catch (e) {
          return d;
        }
      },
      set: function (k, v) {
        try {
          s && s.setItem(k, JSON.stringify(v));
        } catch (e) {}
      },
      del: function (k) {
        try {
          s && s.removeItem(k);
        } catch (e) {}
      },
    };
  }
  var LS = store("localStorage"),
    SS = store("sessionStorage");
  var IC = {
    alert:
      '<path d="M10.3 3.9 1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0z"/><path d="M12 9v4M12 17h.01"/>',
    slides:
      '<rect x="3.5" y="4.5" width="17" height="11.5" rx="2"/><path d="M12 16v3.5M8.5 19.5h7M7.5 12.5l3-3 2 2 4-4"/>',
    search: '<circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/>',
    check: '<path d="m5 12.5 4.5 4.5L19 7.5"/>',
    plus: '<path d="M12 5v14M5 12h14"/>',
    x: '<path d="M6 6l12 12M18 6 6 18"/>',
    image:
      '<rect x="3.5" y="4.5" width="17" height="15" rx="3"/><circle cx="9" cy="10" r="1.6"/><path d="m4 17 5-4.5 4 3.5 3-2.5 4 3.5"/>',
    cert: '<path d="M12 3.5 5 6v5.5c0 4.2 2.8 7.4 7 9 4.2-1.6 7-4.8 7-9V6l-7-2.5Z"/><path d="m9 12 2.2 2.2L15.5 10"/>',
    doc: '<path d="M7 3.5h7l4 4V20a.5.5 0 0 1-.5.5h-10.5a.5.5 0 0 1-.5-.5V4a.5.5 0 0 1 .5-.5Z"/><path d="M14 3.5V8h4M9 12.5h6M9 16h6"/>',
    wa: '<path d="M4 20l1.3-4.2A8 8 0 1 1 8.2 18.8L4 20Z"/><path d="M9.3 8.6c.1 2.6 3 5.5 5.9 5.8l1-1.3-1.9-1-.9.7c-.8-.4-1.5-1.1-1.9-1.9l.7-.9-1-1.9-1.9.5Z"/>',
    sheet: '<rect x="4" y="4" width="16" height="16" rx="3"/><path d="M4 10h16M4 15h16M10 4v16"/>',
    cl: '<path d="m14.5 6-6 6 6 6"/>',
    cr: '<path d="m9.5 6 6 6-6 6"/>',
    down: '<path d="m6 9.5 6 6 6-6"/>',
    trash: '<path d="M5 7h14M10 7V4.5h4V7M7 7l.8 12h8.4L17 7"/>',
    upload: '<path d="M12 16V5M7.5 9.5 12 5l4.5 4.5M5 19h14"/>',
    dl: '<path d="M12 5v11M7.5 11.5 12 16l4.5-4.5M5 19h14"/>',
    zoom: '<circle cx="11" cy="11" r="6.5"/><path d="m20 20-4.3-4.3M11 8.5v5M8.5 11h5"/>',
    copy: '<rect x="8.5" y="8.5" width="11" height="11" rx="2.5"/><path d="M15.5 8.5V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v7.5a2 2 0 0 0 2 2h2.5"/>',
    lock: '<rect x="5" y="10.5" width="14" height="10" rx="2.5"/><path d="M8.5 10.5V8a3.5 3.5 0 0 1 7 0v2.5"/>',
    cmp: '<path d="M4 6h7v13H4zM13 6h7v13h-7z"/><path d="M7.5 10v5M16.5 10v5"/>',
    cube: '<path d="M12 3 20 7.5v9L12 21l-8-4.5v-9z"/><path d="M4 7.5 12 12l8-4.5M12 12v9"/>',
    edit: '<path d="M5 19h4L19 9l-4-4L5 15v4Z"/><path d="m13.5 6.5 4 4"/>',
    arte: '<path d="M19 13.500V17a3 3 0 0 1-3 3H7a3 3 0 0 1-3-3V8a3 3 0 0 1 3-3h4"/><path d="M17 3.500l1.200 3.300 3.300 1.200-3.300 1.200L17 12.500l-1.200-3.300L12.500 8l3.300-1.200zM8 16h7"/>',
  };
  function ic(n, cls) {
    return '<svg class="i' + (cls ? " " + cls : "") + '" viewBox="0 0 24 24" aria-hidden="true">' + IC[n] + "</svg>";
  }
  function fmtNum(v) {
    return typeof v === "number" ? v.toLocaleString("pt-BR", { maximumFractionDigits: 7 }) : String(v);
  }
  function ncmp(a, b) {
    return String(a).localeCompare(String(b), "pt-BR", { numeric: true, sensitivity: "base" });
  }
  var toastT;
  function toast(m, ms) {
    var t = $(".toast");
    if (t) t.remove();
    t = document.createElement("div");
    t.className = "toast";
    t.setAttribute("role", "status");
    t.textContent = m;
    document.body.appendChild(t);
    clearTimeout(toastT);
    toastT = setTimeout(function () {
      t.remove();
    }, ms || 2800);
  }
  function driveId(u) {
    var m = /[?&]id=([\w-]+)/.exec(u || "") || /\/d\/([\w-]+)/.exec(u || "");
    return m ? m[1] : null;
  }
  function lum(hex) {
    var m = /^#?([0-9a-f]{6})$/i.exec(hex || "");
    if (!m) return 0;
    var n = parseInt(m[1], 16),
      c = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map(function (v) {
        v /= 255;
        return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4);
      });
    return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
  }
  function fgOn(hex) {
    return lum(hex) > 0.36 ? "#111915" : "#FFFFFF";
  }
  function loadXLSX() {
    return window.XLSX
      ? Promise.resolve(window.XLSX)
      : new Promise(function (res, rej) {
          var s = document.createElement("script");
          s.src = "https://cdnjs.cloudflare.com/ajax/libs/xlsx/0.18.5/xlsx.full.min.js";
          s.onload = function () {
            res(window.XLSX);
          };
          s.onerror = function () {
            rej(new Error("Não foi possível carregar o leitor de Excel. Verifique a conexão e tente de novo."));
          };
          document.head.appendChild(s);
        });
  }

  /* ===================== capacidades ===================== */
  var ADMIN = false,
    ART = null,
    DL = null,
    WRITER = null;
  function initCaps() {
    if (!window.claude || !window.claude.use) return;
    window.claude
      .use("downloads")
      .then(function (d) {
        DL = d;
      })
      .catch(function () {});
    window.claude
      .use("artifact")
      .then(function (a) {
        ART = a;
      })
      .catch(function () {});
    window.claude
      .use("sample")
      .then(function (x) {
        SAMPLE = x || null;
        if (S.view === "treinamento") renderTreinoView();
      })
      .catch(function () {});
    window.claude
      .use("user")
      .then(function (u) {
        return u ? u.canEdit() : null;
      })
      .then(function (ok) {
        WRITER = ok;
        if (S.view === "admin" && ADMIN) writerNote();
      })
      .catch(function () {});
  }
  /* ---- login do painel ---- */
  function hashPw(salt, pw) {
    var enc = new TextEncoder();
    return crypto.subtle
      .importKey("raw", enc.encode(pw), "PBKDF2", false, ["deriveBits"])
      .then(function (k) {
        return crypto.subtle.deriveBits(
          { name: "PBKDF2", salt: enc.encode(salt), iterations: 120000, hash: "SHA-256" },
          k,
          256,
        );
      })
      .then(function (b) {
        return Array.prototype.map
          .call(new Uint8Array(b), function (x) {
            return ("0" + x.toString(16)).slice(-2);
          })
          .join("");
      });
  }
  function newSalt() {
    var u = new Uint8Array(16);
    crypto.getRandomValues(u);
    return Array.prototype.map
      .call(u, function (x) {
        return ("0" + x.toString(16)).slice(-2);
      })
      .join("");
  }
  function userOf(login) {
    var l = String(login || "")
      .trim()
      .toUpperCase();
    return (D.usuarios || []).filter(function (x) {
      return x.u.toUpperCase() === l;
    })[0];
  }
  function sessionUser() {
    var s = SS.get("bp_admin", null);
    return s && userOf(s.u) ? s.u : null;
  }
  var FAILS = 0,
    LOCK = 0;
  function renderLogin() {
    $("#app").innerHTML =
      '<section class="login"><form class="lcard" id="lf" novalidate><img class="logo-w" src="' +
      LOGO +
      '" alt="ILUMI"><p class="eyebrow">Acesso restrito</p><h1>Painel administrativo</h1><p class="sub">Entre com seu login e senha para gerenciar produtos, bases e cores.</p>' +
      '<div class="field"><label for="lgU">Login</label><input id="lgU" autocomplete="username" autocapitalize="characters" spellcheck="false"></div>' +
      '<div class="field"><label for="lgP">Senha</label><input id="lgP" type="password" autocomplete="current-password"></div>' +
      '<p class="lmsg" id="lgM" role="alert" hidden></p><button class="btn btn-p" type="submit" id="lgB">Entrar</button><a class="link" href="#/">Voltar ao catálogo</a></form></section>' +
      footer();
    $("#lgU").focus();
    $("#lf").addEventListener("submit", function (e) {
      e.preventDefault();
      doLogin();
    });
  }
  function doLogin() {
    var m = $("#lgM"),
      u = $("#lgU").value.trim(),
      pw = $("#lgP").value,
      b = $("#lgB");
    function err(t) {
      m.textContent = t;
      m.hidden = false;
    }
    if (Date.now() < LOCK)
      return err("Muitas tentativas. Aguarde " + Math.ceil((LOCK - Date.now()) / 1000) + " segundos.");
    if (!u || !pw) return err("Informe login e senha.");
    var rec = userOf(u);
    b.disabled = true;
    b.textContent = "Conferindo…";
    (rec ? hashPw(rec.salt, pw) : Promise.resolve(""))
      .then(function (h) {
        b.disabled = false;
        b.textContent = "Entrar";
        if (!rec || h !== rec.h) {
          FAILS++;
          if (FAILS >= 5) {
            LOCK = Date.now() + 30000;
            FAILS = 0;
          }
          $("#lgP").value = "";
          $("#lgP").focus();
          return err("Login ou senha incorretos.");
        }
        FAILS = 0;
        SS.set("bp_admin", { u: rec.u });
        ADMIN = true;
        join();
        renderTop();
        lastView = null;
        route(true);
        toast("Bem-vindo, " + rec.u + ".");
        srvPing().then(function (ok) {
          if (!ok) return;
          srvLogin(rec.u, pw).then(function (j) {
            if (j.ok) toast("Bem-vindo, " + rec.u + ". As alterações serão salvas direto no site.", 5000);
            else
              toast(
                "Entrou no painel, mas o servidor não confirmou a senha. Ao salvar, o site vai pedir a senha de novo.",
                7000,
              );
          });
        });
      })
      .catch(function () {
        b.disabled = false;
        b.textContent = "Entrar";
        err("Este navegador não consegue validar a senha. Use uma versão recente do Chrome, Edge ou Safari.");
      });
  }
  function logout() {
    if (SRV.ok) {
      var fd = new FormData();
      fd.append("acao", "sair");
      srvPost(fd).catch(function () {});
    }
    SS.del("bp_admin");
    ADMIN = false;
    join();
    closeProduct(true);
    renderTop();
    go({ view: "home" });
    toast("Você saiu do painel.");
  }
  function writerNote() {
    var n = $("#wNote");
    if (n) n.hidden = WRITER !== false;
  }
  function saveFile(name, data) {
    if (!DL) {
      try {
        var bl = data instanceof Blob ? data : new Blob([data]),
          a = document.createElement("a");
        a.href = URL.createObjectURL(bl);
        a.download = name;
        document.body.appendChild(a);
        a.click();
        setTimeout(function () {
          URL.revokeObjectURL(a.href);
          a.remove();
        }, 2000);
        return Promise.resolve(true);
      } catch (e) {
        toast("Não foi possível baixar o arquivo.");
        return Promise.resolve(false);
      }
    }
    return DL.save({ filename: name, data: data })
      .then(function () {
        return true;
      })
      .catch(function (e) {
        if (e && e.code === "declined") return false;
        toast(
          e && e.code === "rate_limited"
            ? "Já existe um download aguardando confirmação."
            : "Não foi possível baixar o arquivo.",
        );
        return false;
      });
  }

  /* ===================== dados ===================== */
  var D = null;
  var P = [],
    BY = new Map(),
    LINHAS = [],
    FAMS = [],
    CATS = [],
    UNS = [];
  function certInfo(r) {
    if (!r) return { cs: null };
    if (isUrl(r.url)) return { cs: "link", ce: r.url };
    var t = r.obs || r.url || "",
      n = nrm(t);
    if (!n) return { cs: null };
    if (/nao obrigatori|nao necessita/.test(n)) return { cs: "nao-obrigatoria", ct: t };
    if (/nao encontrad/.test(n)) return { cs: "nao-encontrado", ct: t };
    return { cs: "texto", ct: t };
  }
  var CERT_X = [
    ["num", "Nº do certificado"],
    ["rev", "Revisão do certificado"],
    ["norma", "Norma / Portaria"],
    ["emi", "Emissão do certificado"],
    ["val", "Validade do certificado"],
    ["dc", "Descrição no certificado"],
  ];
  function certMeta(r) {
    if (!r || !(r.num || r.norma || r.val || r.dc)) return null;
    var o = {};
    CERT_X.forEach(function (k) {
      o[k[0]] = r[k[0]] || "";
    });
    return o;
  }
  function certExpired(cm) {
    var m = /(\d{2})\/(\d{2})\/(\d{4})/.exec((cm && cm.val) || "");
    if (!m) return false;
    return new Date(+m[3], +m[2] - 1, +m[1], 23, 59) < new Date();
  }
  function lineColor(l) {
    return (l && D.linhas[l]) || null;
  }
  function isActive(p) {
    return !p.situacao || !/descontinu|inativ|fora de linha/i.test(p.situacao);
  }
  function fmtNcm(s) {
    var d = String(s || "").replace(/\D/g, "");
    return d.length === 8 ? d.slice(0, 4) + "." + d.slice(4, 6) + "." + d.slice(6) : String(s || "").trim();
  }
  function join() {
    var im = new Map(),
      ce = new Map();
    D.imagens.forEach(function (r) {
      if (isUrl(r.url)) im.set(r.c, r.url.trim());
    });
    D.certificados.forEach(function (r) {
      ce.set(r.c, r);
    });
    BY = new Map();
    P = D.produtos.map(function (r) {
      var p = Object.assign({}, r),
        ci = certInfo(ce.get(r.c));
      p.i = im.get(r.c) || null;
      p.im = p.i ? [p.i].concat((D.imgMais || {})[r.c] || []) : [];
      p.cs = ci.cs;
      p.ce = ci.ce || null;
      p.ct = ci.ct || null;
      p.cm = certMeta(ce.get(r.c));
      p._cn = nrm(p.c);
      p._nn = nrm(p.n);
      p._h = nrm(
        [
          p.c,
          p.n,
          p.ncm,
          p.linha,
          p.familia,
          p.categoria,
          p.unidade,
          p.desc,
          p.carac,
          p.aplic,
          p.ct,
          p.cm && p.cm.num,
          p.sp
            .map(function (x) {
              return x[1];
            })
            .join(" "),
        ]
          .filter(Boolean)
          .join(" "),
      );
      BY.set(p.c, p);
      return p;
    });
    /* visitantes não veem produtos sem foto; no painel eles aparecem com aviso */
    if (!ADMIN) {
      P = P.filter(function (p) {
        return p.i;
      });
      BY = new Map(
        P.map(function (p) {
          return [p.c, p];
        }),
      );
    }
    if (typeof GX_IMG !== "undefined") {
      GX_IMG = {};
      GS = {};
    }
    function cnt(f) {
      var m = {};
      P.forEach(function (p) {
        var v = f(p);
        if (v) m[v] = (m[v] || 0) + 1;
      });
      return Object.keys(m)
        .sort(function (a, b) {
          return m[b] - m[a] || ncmp(a, b);
        })
        .map(function (k) {
          return { n: k, c: m[k] };
        });
    }
    LINHAS = cnt(function (p) {
      return p.linha;
    });
    FAMS = cnt(function (p) {
      return p.familia;
    });
    CATS = cnt(function (p) {
      return p.categoria;
    });
    UNS = cnt(function (p) {
      return p.unidade;
    });
  }

  /* ===================== popularidade (por navegador) ===================== */
  var STATS = LS.get("bp_stats", {}),
    stT;
  function track(code, type) {
    var s = STATS[code] || (STATS[code] = {});
    s[type] = (s[type] || 0) + 1;
    clearTimeout(stT);
    stT = setTimeout(function () {
      LS.set("bp_stats", STATS);
    }, 400);
  }
  function popScore(s) {
    if (!s) return 0;
    return Object.keys(PESOS).reduce(function (t, k) {
      return t + (s[k] || 0) * PESOS[k];
    }, 0);
  }
  function featured(n) {
    var out = [],
      by = {};
    P.filter(function (p) {
      return isActive(p) && p.i && p.cs === "link";
    }).forEach(function (p) {
      (by[p.linha || "_"] = by[p.linha || "_"] || []).push(p);
    });
    var ks = Object.keys(by),
      i = 0;
    while (
      out.length < n &&
      ks.some(function (k) {
        return by[k].length > i;
      })
    ) {
      ks.forEach(function (k) {
        if (out.length < n && by[k][i]) out.push(by[k][i]);
      });
      i++;
    }
    return out;
  }
  function popular() {
    var arr = P.filter(isActive)
      .map(function (p) {
        return [p, popScore(STATS[p.c])];
      })
      .filter(function (x) {
        return x[1] > 0;
      })
      .sort(function (a, b) {
        return b[1] - a[1];
      })
      .slice(0, 12)
      .map(function (x) {
        return x[0];
      });
    var hist = arr.length;
    if (arr.length < 12)
      featured(20).forEach(function (p) {
        if (arr.length < 12 && arr.indexOf(p) < 0) arr.push(p);
      });
    return { list: arr, hist: hist };
  }

  /* ===================== seleção ===================== */
  var SEL = {
    list: LS.get("bp_sel", []),
    mats: LS.get("bp_mats", { img: true, cert: true, ficha: true, info: true }),
    phone: "",
    msg: "",
    dirty: false,
  };
  function isSel(c) {
    return SEL.list.indexOf(c) >= 0;
  }
  function saveSel() {
    LS.set("bp_sel", SEL.list);
    LS.set("bp_mats", SEL.mats);
  }
  function selProducts() {
    return SEL.list
      .map(function (c) {
        return BY.get(c);
      })
      .filter(Boolean);
  }
  function toggleSel(c) {
    var i = SEL.list.indexOf(c);
    if (i >= 0) SEL.list.splice(i, 1);
    else SEL.list.push(c);
    saveSel();
    SEL.dirty = false;
    syncSel(true);
    $$(".card").forEach(function (el) {
      if (el.dataset.c === c) {
        el.classList.toggle("sel", isSel(c));
        var b = $(".pick", el);
        if (b) b.setAttribute("aria-pressed", String(isSel(c)));
      }
    });
    var sp = $("#sPick");
    if (sp && sp.dataset.c === c) {
      var s = isSel(c);
      sp.className = "btn " + (s ? "btn-d" : "btn-p");
      sp.innerHTML = s ? ic("check") + "Selecionado" : ic("plus") + "Selecionar";
      sp.setAttribute("aria-pressed", String(s));
    }
    if (S.view === "selecao") renderSelection();
    updSelAll();
  }
  function syncSel(bump) {
    var n = SEL.list.length,
      b = $("#selCount");
    if (!b) return;
    b.textContent = n;
    b.classList.toggle("zero", !n);
    if (bump) {
      b.classList.remove("bump");
      void b.offsetWidth;
      b.classList.add("bump");
    }
    $("#selbarTxt").textContent = n + (n === 1 ? " produto selecionado" : " produtos selecionados");
    $("#selbar").classList.toggle("on", n > 0 && S.view !== "selecao" && S.view !== "admin");
  }

  /* ===================== estado e rotas ===================== */
  var S = {
    view: "home",
    q: "",
    linha: [],
    fam: [],
    cat: [],
    un: [],
    foto: false,
    cert: false,
    inat: false,
    sort: "rel",
    p: null,
    shown: 48,
    tab: "bases",
  };
  var LIST = [];
  var VIEWS = ["home", "catalogo", "selecao", "treinamento", "marketing", "mktprod", "gerador", "admin"];
  function parseHash() {
    var raw = location.hash.replace(/^#\/?/, ""),
      parts = raw.split("?"),
      sp = new URLSearchParams(parts[1] || "");
    var v = parts[0] || "home";
    if (VIEWS.indexOf(v) < 0 || (PUBLICO && v === "admin")) v = "home";
    S.view = v;
    S.q = sp.get("q") || "";
    S.linha = sp.getAll("linha");
    S.fam = sp.getAll("fam");
    S.cat = sp.getAll("cat");
    S.un = sp.getAll("un");
    S.foto = sp.get("foto") === "1";
    S.cert = sp.get("cert") === "1";
    S.inat = sp.get("inat") === "1";
    S.sort = sp.get("ord") || "rel";
    S.p = sp.get("p");
    S.tab = sp.get("tab") || "bases";
    S.g = sp.get("g") || "";
    S.sg = sp.get("sg") || "";
  }
  function toHash() {
    var sp = new URLSearchParams();
    if (S.view === "catalogo") {
      if (S.q) sp.set("q", S.q);
      if (S.g) sp.set("g", S.g);
      if (S.g && S.sg) sp.set("sg", S.sg);
      S.linha.forEach(function (x) {
        sp.append("linha", x);
      });
      S.fam.forEach(function (x) {
        sp.append("fam", x);
      });
      S.cat.forEach(function (x) {
        sp.append("cat", x);
      });
      S.un.forEach(function (x) {
        sp.append("un", x);
      });
      if (S.foto) sp.set("foto", "1");
      if (S.cert) sp.set("cert", "1");
      if (S.inat) sp.set("inat", "1");
      if (S.sort !== "rel") sp.set("ord", S.sort);
    }
    if (S.view === "admin" && S.tab !== "bases") sp.set("tab", S.tab);
    if (S.p) sp.set("p", S.p);
    var qs = sp.toString();
    return "#/" + (S.view === "home" ? "" : S.view) + (qs ? "?" + qs : "");
  }
  function pushState(replace) {
    var h = toHash();
    if (h === location.hash || (h === "#/" && !location.hash)) return;
    try {
      history[replace ? "replaceState" : "pushState"](null, "", h);
    } catch (e) {
      location.hash = h;
    }
  }
  function go(patch) {
    var vc = patch.view && patch.view !== S.view;
    Object.keys(patch).forEach(function (k) {
      S[k] = patch[k];
    });
    if (vc) {
      S.shown = 48;
      if (S.p) {
        closeProduct(true);
        S.p = null;
      }
    }
    pushState(false);
    route(true);
  }

  /* ===================== busca ===================== */
  function tokens(q) {
    return nrm(q)
      .split(/[\s,;]+/)
      .filter(Boolean);
  }
  function baseFilter(p, skip) {
    if (!S.inat && !isActive(p)) return false;
    if (S.foto && !p.i) return false;
    if (S.cert && p.cs !== "link") return false;
    if (skip !== "g" && S.g && !grpMatch(S.g, p)) return false;
    if (skip !== "linha" && S.linha.length && S.linha.indexOf(p.linha || "__none") < 0) return false;
    if (skip !== "fam" && S.fam.length && S.fam.indexOf(p.familia) < 0) return false;
    if (skip !== "cat" && S.cat.length && S.cat.indexOf(p.categoria) < 0) return false;
    if (skip !== "un" && S.un.length && S.un.indexOf(p.unidade) < 0) return false;
    return true;
  }
  function scoreQ(p, tk) {
    var sc = 0;
    for (var i = 0; i < tk.length; i++) {
      var t = tk[i],
        s;
      if (p._cn === t) s = 120;
      else if (p._cn.indexOf(t) === 0) s = 70;
      else if (p._cn.indexOf(t) >= 0) s = 35;
      else if ((" " + p._nn).indexOf(" " + t) >= 0) s = 28;
      else if (p._nn.indexOf(t) >= 0) s = 18;
      else if (p._h.indexOf(t) >= 0) s = 6;
      else return -1;
      sc += s;
    }
    return sc;
  }
  function runSearch(o) {
    o = o || {};
    var tk = tokens(o.q != null ? o.q : S.q),
      out = [];
    P.forEach(function (p) {
      if (o.raw ? !isActive(p) : !baseFilter(p)) return;
      var sc = tk.length ? scoreQ(p, tk) : 0;
      if (sc >= 0) out.push({ p: p, s: sc });
    });
    var sort = o.sort || S.sort;
    out.sort(function (a, b) {
      if (sort === "cod") return ncmp(a.p.c, b.p.c);
      if (sort === "nome") return ncmp(a.p.n, b.p.n);
      if (sort === "linha") return ncmp(a.p.linha || "~", b.p.linha || "~") || ncmp(a.p.c, b.p.c);
      if (b.s !== a.s) return b.s - a.s;
      var fa = a.p.i ? 0 : 1,
        fb = b.p.i ? 0 : 1;
      if (fa !== fb) return fa - fb;
      return ncmp(a.p.linha || "~", b.p.linha || "~") || ncmp(a.p.c, b.p.c);
    });
    return out.map(function (x) {
      return x.p;
    });
  }

  /* ===================== componentes ===================== */
  function phHtml(t) {
    return (
      '<div class="phi" role="img" aria-label="' +
      esc(t) +
      '"><svg viewBox="0 0 120 120" aria-hidden="true"><rect x="14" y="14" width="92" height="92" rx="26"/><circle cx="60" cy="60" r="30"/><circle class="d" cx="48" cy="52" r="4.5"/><circle class="d" cx="72" cy="52" r="4.5"/><circle class="d" cx="60" cy="72" r="4.5"/></svg><span>' +
      esc(t) +
      "</span></div>"
    );
  }
  function imgHtml(p, eager) {
    return p.i
      ? '<img src="' +
          esc(p.i) +
          '" alt="' +
          esc(p.n) +
          '" ' +
          (eager ? "" : 'loading="lazy" ') +
          'width="600" height="600" decoding="async" referrerpolicy="no-referrer" data-c="' +
          esc(p.c) +
          '">'
      : phHtml("Sem foto");
  }
  document.addEventListener(
    "error",
    function (e) {
      var im = e.target;
      if (!im || im.tagName !== "IMG" || !im.dataset.c) return;
      var p = BY.get(im.dataset.c),
        id = driveId(im.getAttribute("src")) || (p && driveId(p.i));
      if (id && !im.dataset.fb) {
        im.dataset.fb = "1";
        im.src = "https://drive.google.com/thumbnail?id=" + id + "&sz=w1000";
        return;
      }
      var d = document.createElement("div");
      d.innerHTML = phHtml("Foto indisponível");
      im.replaceWith(d.firstChild);
    },
    true,
  );
  function lcStyle(l) {
    var c = lineColor(l);
    return c ? "--lc:" + c + ";--lfg:" + fgOn(c) : "";
  }
  function certTag(p, full) {
    if (p.cs === "link")
      return '<span class="tag ok">' + ic("cert") + (full ? "Certificado disponível" : "Certificado") + "</span>";
    if (p.cs === "nao-obrigatoria")
      return (
        '<span class="tag off" title="' +
        esc(p.ct) +
        '">' +
        (full ? esc(p.ct) : "Não necessita de certificação") +
        "</span>"
      );
    if (p.cs === "nao-encontrado") return '<span class="tag warn">Certificado não encontrado</span>';
    if (p.cs === "texto") return '<span class="tag off">' + esc(p.ct) + "</span>";
    return "";
  }
  function lineTag(p) {
    return p.linha
      ? '<span class="tag ln" style="' + lcStyle(p.linha) + '"><i class="dot"></i>' + esc(p.linha) + "</span>"
      : "";
  }
  function card(p) {
    var sel = isSel(p.c);
    return (
      '<article class="card' +
      (sel ? " sel" : "") +
      '" data-c="' +
      esc(p.c) +
      '" style="' +
      lcStyle(p.linha) +
      '">' +
      '<button class="pick" data-act="pick" data-c="' +
      esc(p.c) +
      '" aria-pressed="' +
      sel +
      '" aria-label="Selecionar ' +
      esc(p.c) +
      '">' +
      ic("plus", "p") +
      ic("check", "c") +
      "</button>" +
      '<button class="open" data-act="open" data-c="' +
      esc(p.c) +
      '" aria-label="Abrir ' +
      esc(p.c) +
      ": " +
      esc(p.n) +
      '"><div class="ph">' +
      imgHtml(p) +
      "</div>" +
      '<div class="cb"><div class="code">' +
      esc(p.c) +
      '</div><p class="nm">' +
      esc(p.n) +
      '</p><div class="tags">' +
      lineTag(p) +
      (isActive(p) ? "" : '<span class="tag warn">' + esc(p.situacao) + "</span>") +
      certTag(p) +
      "</div></div></button></article>"
    );
  }

  /* ===================== topo ===================== */
  function renderTop() {
    $("#topIn").innerHTML =
      '<a class="brand" translate="no" href="#/" aria-label="Banco de Produtos ILUMI, início"><img class="logo-c" src="' +
      LOGO +
      '" alt="ILUMI"><span>Banco de<br>Produtos</span></a>' +
      '<nav aria-label="Principal"><a href="#/" data-nav="home">Início</a><a href="#/catalogo" data-nav="catalogo">Catálogo</a><a href="#/treinamento" data-nav="treinamento">Treinamento</a><a href="#/marketing" data-nav="marketing">Catálogo de Produtos PDF</a>' +
      (mpOn() || ADMIN ? '<a href="#/mktprod" data-nav="mktprod">Produtos de Marketing</a>' : "") +
      '<a href="' +
      GERADOR_URL +
      '" data-nav="gerador">Gerador de Artes</a>' +
      (PUBLICO
        ? ""
        : '<a href="#/admin" data-nav="admin" class="adm">' +
          ic(ADMIN ? "edit" : "lock") +
          "Painel administrativo</a>") +
      "</nav>" +
      '<div class="tsearch" role="search">' +
      ic("search") +
      '<label class="sr" for="q">Buscar produto</label><input id="q" type="search" autocomplete="off" placeholder="Código, nome, linha ou família" enterkeyhint="search"></div>' +
      '<a class="admicon" href="#/treinamento" aria-label="Treinamento">' +
      ic("slides") +
      '</a><a class="admicon" href="#/marketing" aria-label="Catálogo de Produtos PDF">' +
      ic("doc") +
      "</a>" +
      (mpOn() || ADMIN
        ? '<a class="admicon" href="#/mktprod" aria-label="Produtos de Marketing">' + ic("image") + "</a>"
        : "") +
      '<a class="admicon" href="' +
      GERADOR_URL +
      '" data-nav="gerador" aria-label="Gerador de Artes">' +
      ic("arte") +
      "</a>" +
      (PUBLICO
        ? ""
        : '<a class="admicon" href="#/admin" aria-label="Painel administrativo">' +
          ic(ADMIN ? "edit" : "lock") +
          "</a>") +
      '<a class="selpill" href="#/selecao" aria-label="Minha seleção">' +
      ic("check") +
      '<span>Minha seleção</span><b id="selCount" class="zero">0</b></a>';
    $("#q").value = S.q;
    bindTopSearch();
    syncSel();
    navCurrent();
  }
  function navCurrent() {
    $$(".top nav a, .top .admicon[data-nav]").forEach(function (a) {
      if (a.dataset.nav === S.view) a.setAttribute("aria-current", "page");
      else a.removeAttribute("aria-current");
    });
  }
  function bindTopSearch() {
    var q = $("#q");
    q.addEventListener("input", function () {
      var v = q.value;
      if (S.view !== "catalogo") {
        go({ view: "catalogo", q: v });
        var n = $("#q");
        n.focus();
        try {
          n.setSelectionRange(v.length, v.length);
        } catch (e) {}
        return;
      }
      S.q = v;
      S.shown = 48;
      pushState(true);
      updateResults();
    });
    q.addEventListener("keydown", function (e) {
      if (e.key === "Enter" && LIST.length === 1) openProduct(LIST[0].c, "q");
    });
  }

  /* ===================== início ===================== */
  function renderHome() {
    var pop = popular(),
      feat = featured(10);
    var withImg = P.filter(function (p) {
        return p.i;
      }).length,
      withCert = P.filter(function (p) {
        return p.cs === "link";
      }).length;
    var lines = LINHAS.map(function (l) {
      return lineTile(l.n, l.c, null, lineImg(l.n), "#/catalogo?linha=" + encodeURIComponent(l.n));
    }).join("");
    var tr = (typeof matList === "function" ? matList("treinos") : [])[0],
      pdf = (typeof matList === "function" ? matList("marketing") : [])[0],
      mp = (typeof mpList === "function" ? mpList() : []).filter(function (m) {
        return m.img;
      })[0];
    var mats = [];
    if (tr)
      mats.push(
        '<a class="hm hm-big" href="#/treinamento"><span class="hm-img">' +
          (tr.cover ? '<img src="' + esc(tr.cover) + '" alt="" loading="lazy">' : "") +
          '</span><span class="hm-t"><b>Treinamento</b><span>' +
          esc(tr.t) +
          "</span></span></a>",
      );
    if (pdf)
      mats.push(
        '<a class="hm" href="#/marketing"><span class="hm-img pdf">' +
          (pdf.cover ? '<img src="' + esc(pdf.cover) + '" alt="" loading="lazy">' : "") +
          '</span><span class="hm-t"><b>Catálogo de Produtos PDF</b><span>' +
          esc(pdf.t) +
          "</span></span></a>",
      );
    mats.push(
      '<a class="hm" href="' +
        GERADOR_URL +
        '"><span class="hm-img sq hm-arte">' +
        ic("arte") +
        '</span><span class="hm-t"><b>Gerador de Artes</b><span>Crie artes com o seu contato para WhatsApp, feed e Stories</span></span></a>',
    );
    if (typeof mpList === "function" && mpOn() && mpList().length)
      mats.push(
        '<a class="hm" href="#/mktprod"><span class="hm-img sq">' +
          (mp ? mpThumb(mp) : "") +
          '</span><span class="hm-t"><b>Produtos de Marketing</b><span>' +
          mpList().length +
          " itens de brinde, display e PDV</span></span></a>",
      );
    $("#app").innerHTML =
      heroBanner() +
      '<section class="sec"><div class="sec-h"><h2>Produtos mais procurados</h2><a class="link" href="#/catalogo">Ver catálogo completo</a></div><div class="rail">' +
      pop.list.map(card).join("") +
      "</div></section>" +
      (lines
        ? '<section class="sec"><div class="sec-h"><h2>Escolha pela linha</h2></div><div class="lines">' +
          lines +
          "</div></section>"
        : "") +
      '<section class="sec"><div class="sec-h"><h2>Escolha pelo tipo de produto</h2></div><div class="fams">' +
      FAMS.map(function (f) {
        return (
          '<a class="fm" href="#/catalogo?fam=' +
          encodeURIComponent(f.n) +
          '"><span>' +
          esc(f.n) +
          "</span><i>" +
          f.c +
          "</i></a>"
        );
      }).join("") +
      "</div></section>" +
      (mats.length
        ? '<section class="sec"><div class="sec-h"><h2>Materiais para vender mais</h2></div><div class="hms n' +
          mats.length +
          '">' +
          mats.join("") +
          "</div></section>"
        : "") +
      (pop.hist && feat.length
        ? '<section class="sec"><div class="sec-h"><h2>Com foto e certificado</h2><a class="link" href="#/catalogo?foto=1&cert=1">Ver todos</a></div><div class="grid">' +
          feat.map(card).join("") +
          "</div></section>"
        : "") +
      footer();
    bindHeroSearch();
    bindHeroSlider();
  }
  /* Banner do início no padrão do novo site ILUMI (fotos das linhas do site novo) */
  var HB_BASE = "https://raw.githubusercontent.com/ilumibrasil/site-ilumi/d9b21c3633d474e8c20528e8f8a5ae6cf16949d5/novo/assets/linhas/";
  var HB_LINHAS = [
    ["i9", "I9"],
    ["slim", "Slim"],
    ["lev", "Lev"],
    ["vivaz", "Vivaz"],
    ["stylus", "Stylus"],
    ["safira", "Safira"],
    ["sobrepor", "Sobrepor"],
  ];
  var HB_T = null;
  function heroBanner() {
    var seta =
      '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 12h14"/><path d="m12 5 7 7-7 7"/></svg>';
    var lupa =
      '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m21 21-4.34-4.34"/><circle cx="11" cy="11" r="8"/></svg>';
    return (
      '<section class="hero hb" aria-label="Apresentação"><div class="hs-w" aria-hidden="true">' +
      HB_LINHAS.map(function (l, i) {
        return (
          '<figure class="hs' +
          (i ? "" : " on") +
          '" data-i="' +
          i +
          '"><picture><source media="(max-width:700px)" srcset="' +
          HB_BASE +
          "painel-" +
          l[0] +
          '.jpg"><img src="' +
          HB_BASE +
          "linha-" +
          l[0] +
          '-1440.jpg" srcset="' +
          HB_BASE +
          "linha-" +
          l[0] +
          "-1440.jpg 1440w, " +
          HB_BASE +
          "linha-" +
          l[0] +
          '.jpg 2880w" sizes="100vw" alt="" ' +
          (i ? 'loading="lazy" ' : 'fetchpriority="high" ') +
          'decoding="async"></picture></figure>'
        );
      }).join("") +
      '</div><div class="hero-veu"></div>' +
      '<div class="hb-c"><p class="olho">ILUMI · desde 1998</p>' +
      "<h1>Foto, certificado e ficha de cada produto.</h1>" +
      '<p class="lead">Busque pelo código, nome ou linha e monte a seleção para enviar ao cliente.</p>' +
      '<div class="hero-cta"><a class="hb-btn hb-pri" href="#/catalogo">Conheça nossos produtos</a><a class="hb-btn hb-vidro" href="https://ilumibrasil.github.io/site-ilumi/sobre/" target="_blank" rel="noopener">Conheça a ILUMI</a></div></div>' +
      '<div class="hero-pe"><div class="hs-legs">' +
      HB_LINHAS.map(function (l, i) {
        return (
          '<a class="hs-leg' +
          (i ? "" : " on") +
          '" data-i="' +
          i +
          '" href="#/catalogo?g=' +
          l[0] +
          '"' +
          (i ? ' tabindex="-1"' : "") +
          ">Linha " +
          l[1] +
          " " +
          seta +
          "</a>"
        );
      }).join("") +
      '</div><div class="hs-dots">' +
      HB_LINHAS.map(function (l, i) {
        return (
          '<button type="button" class="hs-dot" data-ir="' +
          i +
          '" aria-label="Mostrar linha ' +
          l[1] +
          '"' +
          (i ? "" : ' aria-current="true"') +
          "></button>"
        );
      }).join("") +
      '<button type="button" class="hs-pausa" aria-label="Pausar apresentação" aria-pressed="false"><i></i><i></i></button></div></div></section>' +
      '<section class="achar"><div class="achar-box"><h2>Encontre seu produto</h2><p>Busque pelo código, nome, linha ou característica, como “20 A” ou “2P+T”.</p>' +
      '<div class="busca-g" role="search"><span class="bg-ic">' +
      lupa +
      '</span><label class="sr" for="hq">Buscar produto</label><input id="hq" type="search" autocomplete="off" placeholder="Ex.: 12300, tomada 20 A, linha Lev" enterkeyhint="search" value="' +
      esc(S.q) +
      '"><button type="button" class="hb-btn hb-pri hb-buscar" data-act="goq">Buscar</button><div class="sugg" id="sugg" role="listbox" hidden></div></div></div></section>'
    );
  }
  function bindHeroSlider() {
    if (HB_T) {
      clearInterval(HB_T);
      HB_T = null;
    }
    var hero = $(".hb");
    if (!hero) return;
    var sl = $$(".hs", hero),
      legs = $$(".hs-leg", hero),
      dots = $$(".hs-dot", hero),
      pausa = $(".hs-pausa", hero),
      cur = 0,
      parado = window.matchMedia && matchMedia("(prefers-reduced-motion: reduce)").matches;
    function mostra(n) {
      cur = (n + sl.length) % sl.length;
      sl.forEach(function (f, i) {
        f.classList.toggle("on", i === cur);
      });
      legs.forEach(function (a, i) {
        a.classList.toggle("on", i === cur);
        if (i === cur) a.removeAttribute("tabindex");
        else a.setAttribute("tabindex", "-1");
      });
      dots.forEach(function (d, i) {
        if (i === cur) d.setAttribute("aria-current", "true");
        else d.removeAttribute("aria-current");
      });
    }
    function liga() {
      if (HB_T) clearInterval(HB_T);
      HB_T = setInterval(function () {
        if (!document.body.contains(hero)) {
          clearInterval(HB_T);
          HB_T = null;
          return;
        }
        if (!document.hidden) mostra(cur + 1);
      }, 6000);
    }
    dots.forEach(function (d) {
      d.addEventListener("click", function () {
        mostra(+d.getAttribute("data-ir"));
        if (!parado) liga();
      });
    });
    function setPausa(v) {
      parado = v;
      pausa.setAttribute("aria-pressed", v ? "true" : "false");
      pausa.setAttribute("aria-label", v ? "Continuar apresentação" : "Pausar apresentação");
      if (v) {
        clearInterval(HB_T);
        HB_T = null;
      } else liga();
    }
    pausa.addEventListener("click", function () {
      setPausa(!parado);
    });
    setPausa(parado);
  }
  function heroCfg() {
    return D.hero || {};
  }
  function heroStyle(h) {
    h = h || heroCfg();
    var s = [];
    if (h.c1) s.push("--deep:" + h.c1);
    if (h.c2) s.push("--deep-2:" + h.c2);
    if (h.img) {
      var a = h.esc == null ? 0.45 : h.esc;
      s.push(
        "background:linear-gradient(rgba(8,14,10," +
          a +
          "),rgba(8,14,10," +
          a +
          ")),url(" +
          h.img +
          ") center/cover no-repeat",
      );
    }
    return s.join(";");
  }
  function footer() {
    var d = D.meta && D.meta.atualizadoEm ? new Date(D.meta.atualizadoEm).toLocaleDateString("pt-BR") : "";
    return (
      '<footer class="foot"><img class="logo-c" src="' +
      LOGO +
      '" alt="ILUMI"><span class="num">' +
      (d ? "Atualizado em " + d : "") +
      "</span></footer>"
    );
  }
  function bindHeroSearch() {
    var inp = $("#hq"),
      sg = $("#sugg"),
      idx = -1;
    if (!inp) return;
    function upd() {
      S.q = inp.value;
      var q = inp.value.trim();
      if (!q) {
        sg.hidden = true;
        sg.innerHTML = "";
        return;
      }
      var r = runSearch({ q: q, raw: true, sort: "rel" }),
        top = r.slice(0, 6);
      sg.innerHTML = top.length
        ? top
            .map(function (p) {
              return (
                '<button role="option" data-act="open" data-c="' +
                esc(p.c) +
                '" data-from="q"><span class="th">' +
                imgHtml(p, true) +
                '</span><span style="min-width:0"><b>' +
                esc(p.c) +
                '</b><span class="n">' +
                esc(p.n) +
                "</span></span></button>"
              );
            })
            .join("") +
          '<button class="all" data-act="goq"><span>Ver os ' +
          r.length +
          " resultados</span>" +
          ic("cr") +
          "</button>"
        : '<div class="empty" style="padding:22px">Nenhum produto para “' +
          esc(q) +
          "”. Tente outro código ou palavra.</div>";
      sg.hidden = false;
      idx = -1;
    }
    inp.addEventListener("input", upd);
    inp.addEventListener("focus", function () {
      if (inp.value.trim()) upd();
    });
    inp.addEventListener("keydown", function (e) {
      var it = $$("button", sg);
      if (e.key === "Enter") {
        e.preventDefault();
        if (idx >= 0 && it[idx]) it[idx].click();
        else go({ view: "catalogo", q: inp.value.trim() });
      } else if (e.key === "ArrowDown" || e.key === "ArrowUp") {
        e.preventDefault();
        idx = Math.max(-1, Math.min(it.length - 1, idx + (e.key === "ArrowDown" ? 1 : -1)));
        it.forEach(function (b, i) {
          b.classList.toggle("on", i === idx);
        });
        if (idx >= 0) it[idx].scrollIntoView({ block: "nearest" });
      } else if (e.key === "Escape") sg.hidden = true;
    });
  }
  document.addEventListener("click", function (e) {
    var sg = $("#sugg");
    if (sg && !e.target.closest(".hsearch")) sg.hidden = true;
    $$("details.dd[open]").forEach(function (d) {
      if (!d.contains(e.target)) d.open = false;
    });
  });

  /* ===================== catálogo ===================== */
  function renderCatalog() {
    $("#app").innerHTML =
      '<div class="fbar" id="fbar"></div><div class="rhead"><h1 id="rt">Catálogo</h1><span class="cnt" id="cnt" aria-live="polite"></span><button class="btn btn-g btn-sm" data-act="selall" id="selAll" hidden></button></div><div id="d3slot"></div><div class="grid" id="grid"></div><div id="more" style="height:1px"></div>' +
      footer();
    var io = new IntersectionObserver(
      function (en) {
        if (en[0].isIntersecting && LIST.length > S.shown) {
          S.shown += 48;
          drawGrid(true);
        }
      },
      { rootMargin: "700px" },
    );
    io.observe($("#more"));
    updateResults();
  }
  function facet(key, field, all) {
    var tk = tokens(S.q),
      m = {};
    P.forEach(function (p) {
      if (!baseFilter(p, key)) return;
      if (tk.length && scoreQ(p, tk) < 0) return;
      var v = field(p);
      m[v] = (m[v] || 0) + 1;
    });
    return all.map(function (a) {
      return { n: a.n, c: m[a.n] || 0 };
    });
  }
  function ddHtml(key, title, items, sel) {
    if (items.length < 2) return "";
    return (
      '<details class="dd"><summary>' +
      esc(title) +
      (sel.length ? " <b>" + sel.length + "</b>" : "") +
      ic("down") +
      '</summary><div class="menu">' +
      items
        .map(function (f) {
          var on = sel.indexOf(f.n) >= 0;
          return (
            '<label class="opt' +
            (f.c === 0 && !on ? " zero" : "") +
            '"><input type="checkbox" data-f="' +
            key +
            '" value="' +
            esc(f.n) +
            '"' +
            (on ? " checked" : "") +
            "> " +
            esc(f.n) +
            "<i>" +
            f.c +
            "</i></label>"
          );
        })
        .join("") +
      "</div></details>"
    );
  }
  function renderFilters() {
    var openKey = ($("details.dd[open] input") || {}).dataset;
    openKey = openKey && openKey.f;
    var lc = facet(
      "linha",
      function (p) {
        return p.linha;
      },
      LINHAS,
    );
    var h = '<div class="lchips" role="group" aria-label="Linhas e grupos">' + grpChips() + "</div>" + subChips();
    h +=
      '<div class="frow">' +
      ddHtml(
        "cat",
        "Categoria",
        facet(
          "cat",
          function (p) {
            return p.categoria;
          },
          CATS,
        ),
        S.cat,
      ) +
      (P.some(function (p) {
        return !isActive(p);
      })
        ? '<label class="tg"><input type="checkbox" data-t="inat"' +
          (S.inat ? " checked" : "") +
          "> Descontinuados</label>"
        : "") +
      (hasFilters() ? '<button class="link" data-act="clearf">Limpar filtros</button>' : "") +
      '<label class="sr" for="sort">Ordenar</label><select class="sort" id="sort"><option value="rel">Sugeridos</option><option value="cod">Código</option><option value="nome">Nome A-Z</option><option value="linha">Linha</option></select></div>';
    var fb = $("#fbar"),
      sx = ($(".lchips", fb) || {}).scrollLeft || 0;
    fb.innerHTML = h;
    $(".lchips", fb).scrollLeft = sx;
    $("#sort").value = S.sort;
    $("#sort").onchange = function () {
      S.sort = this.value;
      S.shown = 48;
      pushState(true);
      updateResults();
    };
    if (openKey) {
      var i = $('details.dd input[data-f="' + openKey + '"]');
      if (i) i.closest("details").open = true;
    }
  }
  function hasFilters() {
    return !!(
      S.g ||
      S.q ||
      S.linha.length ||
      S.fam.length ||
      S.cat.length ||
      S.un.length ||
      S.foto ||
      S.cert ||
      S.inat
    );
  }
  function updateResults() {
    if (!$("#grid")) return;
    LIST = runSearch();
    var n = LIST.length;
    $("#rt").textContent =
      S.g && grpById(S.g)
        ? grpById(S.g).n + (S.sg ? " · " + S.sg : "")
        : S.linha.length === 1 && !S.fam.length && !S.cat.length
          ? "Linha " + S.linha[0]
          : S.fam.length === 1 && !S.linha.length
            ? S.fam[0]
            : "Catálogo";
    $("#cnt").textContent =
      n.toLocaleString("pt-BR") +
      (n === 1 ? " produto" : " produtos") +
      (S.q.trim() ? " para “" + S.q.trim() + "”" : "");
    drawGrid(false);
    renderFilters();
    updSelAll();
    var d3s = $("#d3slot");
    if (d3s) d3s.innerHTML = d3Banner();
  }
  function updSelAll() {
    var b = $("#selAll");
    if (!b) return;
    var n = LIST.length;
    b.hidden = !n || n > 500;
    var all =
      n &&
      LIST.every(function (p) {
        return isSel(p.c);
      });
    b.dataset.all = all ? "1" : "";
    b.innerHTML = all
      ? ic("x") + "Tirar todos da seleção"
      : ic("plus") + "Selecionar " + (n === 1 ? "este" : "os " + n.toLocaleString("pt-BR"));
  }
  function selectAll() {
    var all = $("#selAll") && $("#selAll").dataset.all;
    if (all) {
      var rm = {};
      LIST.forEach(function (p) {
        rm[p.c] = 1;
      });
      SEL.list = SEL.list.filter(function (c) {
        return !rm[c];
      });
    } else
      LIST.forEach(function (p) {
        if (!isSel(p.c)) SEL.list.push(p.c);
      });
    saveSel();
    SEL.dirty = false;
    syncSel(true);
    $$(".card").forEach(function (el) {
      var s2 = isSel(el.dataset.c);
      el.classList.toggle("sel", s2);
      var b = $(".pick", el);
      if (b) b.setAttribute("aria-pressed", String(s2));
    });
    updSelAll();
    toast(all ? "Produtos removidos da seleção." : "Produtos adicionados à seleção.");
  }
  function drawGrid(append) {
    var g = $("#grid");
    if (!g) return;
    if (!LIST.length) {
      g.innerHTML =
        '<div class="empty" style="grid-column:1/-1"><h2>Nenhum produto encontrado</h2><p>Tente outro código ou palavra, ou remova algum filtro.</p>' +
        (hasFilters()
          ? '<button class="btn btn-g" data-act="clearf" style="margin-top:12px">Limpar busca e filtros</button>'
          : "") +
        "</div>";
      return;
    }
    if (append) g.insertAdjacentHTML("beforeend", LIST.slice(g.children.length, S.shown).map(card).join(""));
    else g.innerHTML = LIST.slice(0, S.shown).map(card).join("");
  }

  /* ===================== ficha do produto ===================== */
  function specGroups(p) {
    var groups = [],
      gi = {};
    p.sp.forEach(function (x) {
      var f = D.campos[x[0]];
      if (!f) return;
      var g = f.g || "Informações";
      if (gi[g] == null) {
        gi[g] = groups.length;
        groups.push({ g: g, rows: [] });
      }
      groups[gi[g]].rows.push([
        f.l,
        f.k === "num" ? fmtNum(x[1]) + (f.u ? " " + f.u.replace(/[()]/g, "") : "") : String(x[1]),
      ]);
    });
    return groups;
  }
  function specTable(p) {
    var gs = specGroups(p);
    if (!gs.length) return '<p class="note">Nenhuma especificação técnica cadastrada.</p>';
    return (
      '<div class="tblw"><table class="ft"><thead><tr><th scope="col">Característica</th><th scope="col">Valor</th></tr></thead><tbody>' +
      gs
        .map(function (g) {
          return (
            '<tr class="g"><td colspan="2">' +
            esc(g.g) +
            "</td></tr>" +
            g.rows
              .map(function (r) {
                return "<tr><td>" + esc(r[0]) + "</td><td>" + esc(r[1]) + "</td></tr>";
              })
              .join("")
          );
        })
        .join("") +
      "</tbody></table></div>"
    );
  }
  function matBtn(p, kind) {
    var m = {
      img: { t: "Imagem", i: "image", url: p.i, off: "Foto não cadastrada", on: "Abrir imagem" },
      cert: {
        t: "Certificado",
        i: "cert",
        url: p.cs === "link" ? p.ce : null,
        off: p.ct || "Certificado não cadastrado",
        on: "Abrir certificado",
      },
      ficha: {
        t: "Ficha técnica",
        i: "doc",
        url: p.fi || p.ficha,
        off: "Arquivo não cadastrado; dados na tabela abaixo",
        on: "Abrir arquivo",
      },
    }[kind];
    if (kind === "ficha")
      return (
        '<button type="button" class="mat ok" data-act="pdf" data-c="' +
        esc(p.c) +
        '"><b>' +
        ic("doc") +
        "Ficha técnica</b><small>Baixar PDF</small></button>"
      );
    if (isUrl(m.url))
      return (
        '<a class="mat ok" href="' +
        esc(m.url) +
        '" target="_blank" rel="noopener" data-act="mat" data-c="' +
        esc(p.c) +
        '"><b>' +
        ic(m.i) +
        m.t +
        "</b><small>" +
        m.on +
        "</small></a>"
      );
    return '<div class="mat off"><b>' + ic(m.i) + m.t + "</b><small>" + esc(m.off) + "</small></div>";
  }
  function waUrl(msg, phone) {
    var d = String(phone || "").replace(/\D/g, "");
    if (d && (d.length === 10 || d.length === 11)) d = WA_PAIS + d;
    return "https://wa.me/" + d + "?text=" + encodeURIComponent(msg);
  }
  function oneMsg(p) {
    var L = ["Olá! Seguem os materiais do produto solicitado:", "", "• " + p.c + " - " + p.n];
    if (p.i) L.push("", "Imagem:", p.i);
    if (p.cs === "link") L.push("", "Certificado:", p.ce);
    if (p.ficha) L.push("", "Ficha técnica:", p.ficha);
    return L.join("\n");
  }
  function certRows(p) {
    var m = p.cm;
    if (!m) return [];
    var r = [];
    if (m.num) r.push(["Certificado", m.num + (m.rev ? " · revisão " + m.rev : "")]);
    if (m.norma) r.push(["Norma / Portaria", m.norma]);
    if (m.emi) r.push(["Emissão", m.emi]);
    if (m.val) r.push(["Validade", m.val + (certExpired(m) ? " (vencido)" : "")]);
    if (m.dc) r.push(["Descrição no certificado", m.dc]);
    return r;
  }
  function certBlock(p) {
    var r = certRows(p);
    if (r.length)
      return (
        '<div class="s-sec"><h3>Certificação</h3>' +
        (certExpired(p.cm)
          ? '<p class="note warnt">A validade deste certificado já passou. Confira se existe uma revisão mais nova.</p>'
          : "") +
        '<div class="tblw"><table class="ft"><tbody>' +
        r
          .map(function (x) {
            return "<tr><td>" + esc(x[0]) + "</td><td>" + esc(x[1]) + "</td></tr>";
          })
          .join("") +
        "</tbody></table></div></div>"
      );
    if (p.cs === "nao-obrigatoria")
      return '<div class="s-sec"><h3>Certificação</h3><p class="tx">Certificação não obrigatória para este produto.</p></div>';
    return "";
  }
  function openProduct(code, from) {
    var p = BY.get(code);
    if (!p) return;
    var prev = S.p;
    S.p = code;
    pushState(!!prev);
    track(code, "views");
    if (S.q.trim() && (from === "q" || (from === "grid" && S.view === "catalogo"))) track(code, "searches");
    var idx = LIST.indexOf(p),
      sel = isSel(code);
    var txt = [
      ["Descrição", p.desc],
      ["Características", p.carac],
      ["Aplicações", p.aplic],
    ].filter(function (x) {
      return x[1] && String(x[1]).trim();
    });
    var html =
      '<div class="sheet" role="dialog" aria-modal="true" aria-label="Produto ' +
      esc(p.c) +
      '" style="' +
      lcStyle(p.linha) +
      '">' +
      '<button class="xbtn" data-act="close" aria-label="Fechar">' +
      ic("x") +
      "</button>" +
      '<div class="s-left">' +
      (p.linha
        ? '<div class="lrow"><span class="lname"><i class="dot"></i>Linha ' +
          esc(p.linha) +
          "</span>" +
          (d3List(p.linha).length
            ? '<button class="d3chip" data-act="d3" data-v="' + esc(p.linha) + '">' + ic("cube") + "Ver em 3D</button>"
            : "") +
          "</div>"
        : "") +
      '<button class="s-img" data-act="zoom" ' +
      (p.i ? "" : 'disabled style="cursor:default"') +
      ' aria-label="Ampliar imagem">' +
      imgHtml(p, true) +
      (p.i ? '<span class="zm">' + ic("zoom") + "Ampliar</span>" : "") +
      "</button>" +
      (p.im && p.im.length > 1
        ? '<div class="s-thumbs" role="group" aria-label="Fotos do produto">' +
          p.im
            .map(function (u, k) {
              return (
                '<button data-act="simg" data-v="' +
                k +
                '" aria-pressed="' +
                (k === 0) +
                '" aria-label="Foto ' +
                (k + 1) +
                '"><img src="' +
                esc(u) +
                '" alt="" loading="lazy" referrerpolicy="no-referrer" data-c="' +
                esc(p.c) +
                '"></button>'
              );
            })
            .join("") +
          "</div>"
        : "") +
      (idx >= 0
        ? '<div class="s-nav"><button data-act="prev" aria-label="Produto anterior"' +
          (idx <= 0 ? " disabled" : "") +
          ">" +
          ic("cl") +
          '</button><button data-act="next" aria-label="Próximo produto"' +
          (idx >= LIST.length - 1 ? " disabled" : "") +
          ">" +
          ic("cr") +
          "</button></div>"
        : "") +
      "</div>" +
      '<div class="s-right"><div class="s-code">CÓDIGO ' +
      esc(p.c) +
      "</div><h2>" +
      esc(p.n) +
      "</h2>" +
      '<div class="tags">' +
      lineTag(p) +
      (p.familia ? '<span class="tag">' + esc(p.familia) + "</span>" : "") +
      (p.categoria ? '<span class="tag">' + esc(p.categoria) + "</span>" : "") +
      (p.unidade ? '<span class="tag">Unidade ' + esc(p.unidade) + "</span>" : "") +
      (isActive(p) ? "" : '<span class="tag warn">' + esc(p.situacao) + "</span>") +
      "</div>" +
      '<div class="s-act"><button class="btn ' +
      (sel ? "btn-d" : "btn-p") +
      '" data-act="pick" data-c="' +
      esc(p.c) +
      '" id="sPick" aria-pressed="' +
      sel +
      '">' +
      (sel ? ic("check") + "Selecionado" : ic("plus") + "Selecionar") +
      "</button>" +
      (isActive(p) && p.i /* o gerador só traz produtos ativos e com foto */
        ? '<a class="btn btn-g" href="' +
          GERADOR_URL +
          "?p=" +
          encodeURIComponent(p.c) +
          '">' +
          ic("arte") +
          "Criar arte</a>"
        : "") +
      '<a class="btn btn-g" href="' +
      esc(waUrl(oneMsg(p), "")) +
      '" target="_blank" rel="noopener" data-act="waone" data-c="' +
      esc(p.c) +
      '">' +
      ic("wa") +
      "Enviar no WhatsApp</a>" +
      "</div>" +
      (ADMIN
        ? '<div class="s-adm"><button class="btn btn-g btn-sm" data-act="edit" data-c="' +
          esc(p.c) +
          '">' +
          ic("edit") +
          'Editar produto</button><button class="btn btn-x btn-sm" data-act="del" data-c="' +
          esc(p.c) +
          '">' +
          ic("trash") +
          "Excluir produto</button></div>"
        : "") +
      '<div class="s-sec"><h3>Materiais</h3><div class="matg">' +
      matBtn(p, "img") +
      matBtn(p, "cert") +
      matBtn(p, "ficha") +
      "</div></div>" +
      txt
        .map(function (x) {
          return '<div class="s-sec"><h3>' + x[0] + '</h3><p class="tx">' + esc(x[1]) + "</p></div>";
        })
        .join("") +
      certBlock(p) +
      (p.ncm
        ? '<div class="s-sec"><h3>Classificação fiscal</h3><div class="tblw"><table class="ft"><tbody><tr><td style="width:58%">NCM</td><td>' +
          esc(p.ncm) +
          "</td></tr></tbody></table></div></div>"
        : "") +
      '<div class="s-sec"><h3>Especificações técnicas</h3>' +
      specTable(p) +
      "</div></div></div>";
    var w = $("#sw"),
      first = !w;
    if (first) {
      w = document.createElement("div");
      w.id = "sw";
      w.className = "sw";
      w.addEventListener("mousedown", function (e) {
        if (e.target === w) closeProduct();
      });
      $("#layer").appendChild(w);
      document.body.style.overflow = "hidden";
      w._ret = document.activeElement;
    }
    w.innerHTML = html;
    if (!first) $(".sheet", w).style.animation = "none";
    $(".xbtn", w).focus({ preventScroll: true });
  }

  /* ===================== ficha técnica em PDF ===================== */
  function loadJsPDF() {
    return window.jspdf
      ? Promise.resolve(window.jspdf.jsPDF)
      : new Promise(function (res, rej) {
          var s = document.createElement("script");
          s.src = "https://cdnjs.cloudflare.com/ajax/libs/jspdf/2.5.1/jspdf.umd.min.js";
          s.onload = function () {
            res(window.jspdf.jsPDF);
          };
          s.onerror = function () {
            rej(new Error("Não foi possível carregar o gerador de PDF. Verifique a conexão e tente de novo."));
          };
          document.head.appendChild(s);
        });
  }
  function imgData(src, ms) {
    return new Promise(function (res) {
      if (!src) return res(null);
      var done = false,
        im = new Image();
      im.crossOrigin = "anonymous";
      im.referrerPolicy = "no-referrer";
      var fin = function (v) {
        if (!done) {
          done = true;
          res(v);
        }
      };
      setTimeout(function () {
        fin(null);
      }, ms || 7000);
      im.onload = function () {
        try {
          var w = im.naturalWidth,
            h = im.naturalHeight,
            k = Math.min(1, 900 / Math.max(w, h)),
            c = document.createElement("canvas");
          c.width = Math.round(w * k);
          c.height = Math.round(h * k);
          var x = c.getContext("2d");
          x.fillStyle = "#fff";
          x.fillRect(0, 0, c.width, c.height);
          x.drawImage(im, 0, 0, c.width, c.height);
          fin({ d: c.toDataURL("image/jpeg", 0.88), w: c.width, h: c.height });
        } catch (e) {
          fin(null);
        }
      };
      im.onerror = function () {
        fin(null);
      };
      im.src = src;
    });
  }
  function productPhoto(p) {
    var id = driveId(p.i);
    var tries = id
      ? [
          "https://lh3.googleusercontent.com/d/" + id + "=w900",
          "https://drive.google.com/thumbnail?id=" + id + "&sz=w900",
        ]
      : [p.i];
    var i = 0;
    function next() {
      if (i >= tries.length) return Promise.resolve(null);
      return imgData(tries[i++], 6000).then(function (r) {
        return r || next();
      });
    }
    return next();
  }
  function hexRgb(h) {
    h = String(h || "#149546").replace("#", "");
    if (h.length === 3) h = h.replace(/(.)/g, "$1$1");
    var n = parseInt(h, 16);
    return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
  }
  function pdfTxt(s) {
    return String(s == null ? "" : s)
      .replace(/[‘’]/g, "'")
      .replace(/[“”]/g, '"')
      .replace(/–/g, "-")
      .replace(/[^\x00-\xFF•—€]/g, "");
  }
  function loadQR() {
    return window.qrcode
      ? Promise.resolve(window.qrcode)
      : new Promise(function (res) {
          var s = document.createElement("script");
          s.src = "https://cdnjs.cloudflare.com/ajax/libs/qrcode-generator/1.4.4/qrcode.min.js";
          s.onload = function () {
            res(window.qrcode || null);
          };
          s.onerror = function () {
            res(null);
          };
          document.head.appendChild(s);
        });
  }
  function pngData(src, ms) {
    return new Promise(function (res) {
      if (!src) return res(null);
      var done = false,
        im = new Image();
      var fin = function (v) {
        if (!done) {
          done = true;
          res(v);
        }
      };
      setTimeout(function () {
        fin(null);
      }, ms || 4000);
      im.onload = function () {
        try {
          var c = document.createElement("canvas");
          c.width = im.naturalWidth;
          c.height = im.naturalHeight;
          c.getContext("2d").drawImage(im, 0, 0);
          fin({ d: c.toDataURL("image/png"), w: c.width, h: c.height });
        } catch (e) {
          fin(null);
        }
      };
      im.onerror = function () {
        fin(null);
      };
      im.src = src;
    });
  }
  var LOGIST = /^(Dimensões com embalagem|Peso líquido|Código de barras|Embalagem de transporte)/i;
  function pdfFonts(doc) {
    [
      ["5", FONT_M5, "normal"],
      ["7", FONT_M7, "bold"],
      ["9", FONT_M9, "normal"],
    ].forEach(function (f) {
      doc.addFileToVFS("Mont" + f[0] + ".ttf", f[1]);
      doc.addFont("Mont" + f[0] + ".ttf", f[0] === "9" ? "MontBlack" : "Mont", f[2]);
    });
  }
  function mapLimit(arr, n, fn, prog) {
    var out = new Array(arr.length),
      i = 0,
      done = 0;
    return new Promise(function (res) {
      if (!arr.length) return res(out);
      function next() {
        if (i >= arr.length) return;
        var k = i++;
        fn(arr[k])
          .then(
            function (v) {
              out[k] = v;
            },
            function () {
              out[k] = null;
            },
          )
          .then(function () {
            done++;
            if (prog) prog(done, arr.length);
            if (done === arr.length) res(out);
            else next();
          });
      }
      for (var j = 0; j < Math.min(n, arr.length); j++) next();
    });
  }
  // marca trechos importantes em negrito: números com unidade, normas, linha, certificado
  function boldMarks(s) {
    s = String(s || "");
    return s.replace(
      /(TÜV\s*\d+\.\d+|INMETRO|NBR\s*[\d\-]+|\b\d+(?:[.,]\d+)?\s?(?:A|V~|V|W|m|mm|mm²|K|°|kg)\b(?:\s?\/\s?\d+(?:[.,]\d+)?\s?(?:A|V~|V|W|m|mm|K|°|kg)\b)*|linha\s+(?:Slim Box|Vivaz Preta|[A-ZÀ-Ú][\wÀ-ú]*(?:\s9)?)|bivolt|2P\+T|2PU\+T|\b2P\b)/gi,
      "\u0001$1\u0002",
    );
  }
  function richLines(doc, s, w, size) {
    var toks = [],
      bold = false,
      buf = "";
    function push() {
      if (buf) {
        if (bold) toks.push({ t: buf, b: true });
        else
          buf.split(/(\s+)/).forEach(function (t) {
            if (t) toks.push({ t: t, b: false });
          });
        buf = "";
      }
    }
    for (var i = 0; i < s.length; i++) {
      var ch = s[i];
      if (ch === "\u0001") {
        push();
        bold = true;
      } else if (ch === "\u0002") {
        push();
        bold = false;
      } else buf += ch;
    }
    push();
    var lines = [],
      cur = [],
      cw = 0;
    function wid(t) {
      doc.setFont("Mont", t.b ? "bold" : "normal");
      doc.setFontSize(size);
      return doc.getTextWidth(pdfTxt(t.t));
    }
    toks.forEach(function (t) {
      var isSp = /^\s+$/.test(t.t);
      var tw = wid(t);
      if (isSp) {
        if (cur.length) {
          cur.push(t);
          cw += tw;
        }
        return;
      }
      if (cw + tw > w && cur.length) {
        var carry = [];
        while (cur.length && !/^\s+$/.test(cur[cur.length - 1].t) && cur.length > 1) {
          carry.unshift(cur.pop());
        }
        if (
          !cur.length ||
          !cur.some(function (x) {
            return !/^\s+$/.test(x.t);
          })
        ) {
          cur = cur.concat(carry);
          carry = [];
        }
        while (cur.length && /^\s+$/.test(cur[cur.length - 1].t)) cur.pop();
        lines.push(cur);
        cur = carry;
        cw = carry.reduce(function (a2, x) {
          return a2 + wid(x);
        }, 0);
      }
      cur.push(t);
      cw += tw;
    });
    if (cur.length) lines.push(cur);
    return lines;
  }
  function drawRich(doc, lines, x, y, size, lh, col) {
    lines.forEach(function (L) {
      var xx = x;
      L.forEach(function (t) {
        doc.setFont("Mont", t.b ? "bold" : "normal");
        doc.setFontSize(size);
        doc.setTextColor(col[0], col[1], col[2]);
        var s = pdfTxt(t.t);
        doc.text(s, xx, y);
        xx += doc.getTextWidth(s);
      });
      y += lh;
    });
    return y;
  }
  /* medidas e peso para a ficha técnica (campos logísticos do cadastro) */
  function bcDigits(v) {
    var s = String(v == null ? "" : v)
      .replace(/\.0+$/, "")
      .replace(/\D/g, "");
    return s;
  }
  function bcModules(code) {
    /* devolve [tipo, larguras alternadas barra/espaço em módulos] */
    var d = bcDigits(code);
    if (d.length === 13 || d.length === 12) {
      if (d.length === 12) {
        var sm = 0;
        for (var i = 0; i < 12; i++) sm += +d[i] * (i % 2 ? 3 : 1);
        d += String((10 - (sm % 10)) % 10);
      }
      var L = [
          "0001101",
          "0011001",
          "0010011",
          "0111101",
          "0100011",
          "0110001",
          "0101111",
          "0111011",
          "0110111",
          "0001011",
        ],
        G = [
          "0100111",
          "0110011",
          "0011011",
          "0100001",
          "0011101",
          "0111001",
          "0000101",
          "0010001",
          "0001001",
          "0010111",
        ],
        R = [
          "1110010",
          "1100110",
          "1101100",
          "1000010",
          "1011100",
          "1001110",
          "1010000",
          "1000100",
          "1001000",
          "1110100",
        ],
        PAR = ["LLLLLL", "LLGLGG", "LLGGLG", "LLGGGL", "LGLLGG", "LGGLLG", "LGGGLL", "LGLGLG", "LGLGGL", "LGGLGL"];
      var bits = "101",
        pr = PAR[+d[0]];
      for (var j = 1; j < 7; j++) bits += (pr[j - 1] === "L" ? L : G)[+d[j]];
      bits += "01010";
      for (j = 7; j < 13; j++) bits += R[+d[j]];
      bits += "101";
      var w = [],
        c = bits[0],
        n = 0;
      for (j = 0; j < bits.length; j++) {
        if (bits[j] === c) n++;
        else {
          w.push(n);
          c = bits[j];
          n = 1;
        }
      }
      w.push(n);
      return ["EAN-13", w, d];
    }
    if (d.length === 14) {
      var P = ["nnwwn", "wnnnw", "nwnnw", "wwnnn", "nnwnw", "wnwnn", "nwwnn", "nnnww", "wnnwn", "nwnwn"],
        K = 2.5,
        w2 = [1, 1, 1, 1];
      for (var a = 0; a < 14; a += 2) {
        var pb = P[+d[a]],
          ps = P[+d[a + 1]];
        for (var b = 0; b < 5; b++) {
          w2.push(pb[b] === "w" ? K : 1);
          w2.push(ps[b] === "w" ? K : 1);
        }
      }
      w2.push(K, 1, 1);
      return ["ITF-14", w2, d];
    }
    return null;
  }
  function fichaBarras(p) {
    var v = {};
    (p.sp || []).forEach(function (x) {
      v[x[0]] = x[1];
    });
    var L = [
      [7, "Unidade"],
      [9, "Caixa única"],
      [18, "Caixa inner"],
      [27, "Caixa master"],
    ]
      .map(function (x) {
        var d = bcDigits(v[x[0]]);
        return d.length >= 12 && /[1-9]/.test(d) ? [x[1], d] : null;
      })
      .filter(Boolean);
    var main = null;
    for (var i = 0; i < L.length && !main; i++) {
      var m = bcModules(L[i][1]);
      if (m) main = { rot: L[i][0], t: m[0], w: m[1], d: m[2] };
    }
    return { main: main, list: L };
  }
  function fichaMedidas(p) {
    var v = {};
    (p.sp || []).forEach(function (x) {
      v[x[0]] = x[1];
    });
    var nf = function (n, d) {
      return typeof n === "number"
        ? n.toLocaleString("pt-BR", { maximumFractionDigits: d == null ? 3 : d })
        : String(n);
    };
    var dim = function (c, l, a, dm) {
      var s = "";
      if (v[c] && v[l] && v[a]) s = nf(v[c], 1) + " × " + nf(v[l], 1) + " × " + nf(v[a], 1) + " mm";
      else if (v[dm]) s = "Ø " + nf(v[dm], 1) + " mm" + (v[a] ? " × " + nf(v[a], 1) + " mm" : "");
      if (s && v[dm] && v[c]) s += " · Ø " + nf(v[dm], 1) + " mm";
      return s;
    };
    var kg = function (i) {
      return v[i] != null && v[i] !== "" ? nf(v[i]) + " kg" : "";
    };
    var R = [],
      d = dim(2, 3, 4, 5);
    if (d) R.push(["Medidas c/ embalagem (C × L × A)", d]);
    if (kg(0)) R.push(["Peso líquido", kg(0)]);
    if (kg(1)) R.push(["Peso bruto", kg(1)]);
    [
      ["Caixa única", 8, 10, 11, 12, 13, 16],
      ["Caixa inner", 17, 19, 20, 21, 22, 25],
      ["Caixa master", 26, 28, 29, 30, -1, 33],
    ].forEach(function (b) {
      var dd = dim(b[2], b[3], b[4], b[5]),
        w = kg(b[6]);
      if (!dd && !w) return;
      R.push([
        b[0] + (v[b[1]] ? " · " + nf(v[b[1]], 0) + " pçs" : ""),
        [dd, w ? "peso bruto " + w : ""].filter(Boolean).join(" · "),
      ]);
    });
    return R;
  }
  function drawFicha(doc, p, ph, lg, QR) {
    var W = 210,
      H = 297,
      M = 14;
    var br = hexRgb((D.tema && D.tema.destaque) || TEMA_DEF.destaque),
      dk = br.map(function (v) {
        return Math.round(v * 0.62);
      }),
      lc = hexRgb(lineColor(p.linha) || "#5B6B7C");
    var ink = [24, 32, 28],
      mut = [105, 114, 109],
      line = [226, 231, 228],
      soft = [246, 248, 247],
      tint = br.map(function (v) {
        return Math.round(v * 0.09 + 255 * 0.91);
      });
    function T(s) {
      return pdfTxt(s);
    }
    function F(st, sz, c) {
      if (st === "black") doc.setFont("MontBlack", "normal");
      else doc.setFont("Mont", st === "bold" ? "bold" : "normal");
      doc.setFontSize(sz);
      c = c || ink;
      doc.setTextColor(c[0], c[1], c[2]);
    }
    function fill(c) {
      doc.setFillColor(c[0], c[1], c[2]);
    }
    function caps(t, x, yy, sz, c) {
      F("black", sz || 7.6, c || dk);
      doc.setCharSpace(0.35);
      doc.text(T(String(t).toUpperCase()), x, yy);
      doc.setCharSpace(0);
    }
    function head(t, x, yy) {
      caps(t, x, yy, 8);
      fill(br);
      doc.rect(x, yy + 1.8, 9, 0.9, "F");
    }
    var cm = p.cm,
      certOk = cm && cm.num,
      venc = certOk && certExpired(cm);
    var qrs = [];
    if (p.cs === "link" && isUrl(p.ce)) qrs.push([p.ce, "Certificado"]);
    var fts = (p.im && p.im.length ? p.im : [p.i]).filter(isUrl);
    fts.forEach(function (u, k) {
      qrs.push([u, fts.length > 1 ? "Foto " + (k + 1) : "Foto do produto"]);
    });
    // faixa
    fill(br);
    doc.rect(0, 0, W, 44, "F");
    fill(dk);
    doc.rect(0, 44, W, 1.2, "F");
    if (lg) {
      var lh0 = 12,
        lw0 = (lh0 * lg.w) / lg.h;
      doc.addImage(lg.d, "PNG", M, 11, lw0, lh0, "logoW", "FAST");
    }
    caps("Ficha técnica", M, 32, 7.6, [255, 255, 255]);
    F("normal", 8, [255, 255, 255]);
    doc.text(T("Código " + p.c), M, 37.5);
    var BC = fichaBarras(p);
    if (BC.main) {
      var cw = 44,
        ch = 27,
        cx = W - M - 74 - 6 - cw,
        cy = 11;
      fill([255, 255, 255]);
      doc.roundedRect(cx, cy, cw, ch, 3, 3, "F");
      var mods = BC.main.w.reduce(function (a, b) {
          return a + b;
        }, 0),
        bw = cw - 8,
        mw = bw / mods,
        xx = cx + 4,
        barH = 12.5;
      fill(ink);
      BC.main.w.forEach(function (wd, i) {
        if (i % 2 === 0) doc.rect(xx, cy + 3.5, wd * mw, barH, "F");
        xx += wd * mw;
      });
      F("normal", 7, ink);
      var dg = BC.main.d;
      doc.text(dg, cx + cw / 2 - doc.getTextWidth(dg) / 2, cy + 3.5 + barH + 3.8);
      F("normal", 5.4, mut);
      var tl = BC.main.t + " · " + BC.main.rot;
      doc.text(T(tl), cx + cw / 2 - doc.getTextWidth(T(tl)) / 2, cy + 3.5 + barH + 7.2);
    }
    // foto
    var PS = 74,
      px = W - M - PS,
      py = 24;
    doc.setDrawColor(line[0], line[1], line[2]);
    doc.setLineWidth(0.3);
    fill([255, 255, 255]);
    doc.roundedRect(px, py, PS, PS, 4, 4, "FD");
    if (ph) {
      var k = Math.min((PS - 8) / ph.w, (PS - 8) / ph.h),
        iw = ph.w * k,
        ih = ph.h * k;
      doc.addImage(ph.d, "JPEG", px + (PS - iw) / 2, py + (PS - ih) / 2, iw, ih);
    } else {
      F("normal", 7.5, mut);
      doc.text("Foto disponível no catálogo", px + PS / 2, py + PS / 2, { align: "center" });
    }
    // título
    var tw = px - M - 8,
      y = 56;
    if (p.linha) {
      caps(
        "Linha " + p.linha,
        M,
        y,
        7.6,
        lc.map(function (v) {
          return Math.round(v * 0.8);
        }),
      );
      y += 6.5;
    }
    F("black", 15);
    doc
      .splitTextToSize(T(p.n), tw)
      .slice(0, 4)
      .forEach(function (l) {
        doc.text(l, M, y);
        y += 6.4;
      });
    if (certOk) {
      y += 2;
      F("bold", 7.4);
      var lbl = venc ? "Certificado vencido" : "Certificado INMETRO · " + cm.num,
        sw = doc.getTextWidth(T(lbl)) + 11;
      fill(venc ? [255, 240, 219] : tint);
      doc.roundedRect(M, y - 4.3, sw, 6.8, 3.4, 3.4, "F");
      fill(venc ? [176, 106, 0] : br);
      doc.circle(M + 3.6, y - 0.9, 2, "F");
      doc.setDrawColor(255, 255, 255);
      doc.setLineWidth(0.45);
      doc.lines(
        [
          [0.7, 0.7],
          [1.3, -1.4],
        ],
        M + 2.7,
        y - 0.9,
      );
      F("bold", 7.4, venc ? [150, 90, 0] : dk);
      doc.text(T(lbl), M + 7, y);
      y += 6;
    }
    var descTop = y + 4.5;
    // dados
    var items = String(p.carac || "")
      .split(/\n+/)
      .map(function (l) {
        return l.replace(/^[•\-\*]\s*/, "").trim();
      })
      .filter(function (l) {
        return l && !LOGIST.test(l);
      });
    var specs = [],
      tags = [];
    items.forEach(function (l) {
      var m = /^([^:]{2,40}):\s*(.+)$/.exec(l);
      var cp = function (x) {
        return x.charAt(0).toUpperCase() + x.slice(1);
      };
      if (m) specs.push([cp(m[1]), cp(m[2])]);
      else tags.push(cp(l));
    });
    if (
      p.linha &&
      !specs.some(function (s) {
        return /^linha$/i.test(s[0]);
      })
    )
      specs.push(["Linha", p.linha]);
    var dmr = fichaMedidas(p);
    var GAP = 9,
      CW1 = (W - 2 * M - GAP) * 0.55,
      CW2 = W - 2 * M - GAP - CW1,
      BOT = H - 19,
      KW = CW1 * 0.42;
    var QS = qrs.length > 2 ? 21 : 25,
      QG = qrs.length > 2 ? 5 : 9,
      QPR = Math.max(1, Math.floor((CW2 + QG) / (QS + QG))),
      QROWS = Math.ceil(qrs.length / QPR);
    function plan(f, ns, nt) {
      var o = { f: f },
        lh = f * 0.5;
      o.desc = richLines(doc, boldMarks(p.desc), tw, f);
      o.colTop = Math.max(descTop + o.desc.length * lh + 5, py + PS + 11);
      // coluna 1: especificações + destaques
      o.sp = specs.slice(0, ns).map(function (s) {
        F("normal", f - 1);
        var a = doc.splitTextToSize(T(s[0]), KW - 3);
        F("bold", f - 0.8);
        var b = doc.splitTextToSize(T(s[1]), CW1 - KW - 4);
        return { k: a, v: b, h: Math.max(a.length, b.length) * (lh - 0.6) + 3.2 };
      });
      var h1 = o.sp.length
        ? 8 +
          o.sp.reduce(function (t, r) {
            return t + r.h;
          }, 0) +
          6
        : 0;
      o.dm = dmr.map(function (s) {
        F("normal", f - 1);
        var a = doc.splitTextToSize(T(s[0]), KW - 3);
        F("bold", f - 0.8);
        var b = doc.splitTextToSize(T(s[1]), CW1 - KW - 4);
        return { k: a, v: b, h: Math.max(a.length, b.length) * (lh - 0.6) + 3.2 };
      });
      if (o.dm.length)
        h1 +=
          8 +
          o.dm.reduce(function (t, r) {
            return t + r.h;
          }, 0) +
          6;
      // chips
      var hw = (CW1 - 6) / 2;
      F("normal", f - 0.9);
      var tl = tags.slice(0, nt).map(function (t) {
        return doc.splitTextToSize(T(t), hw - 6);
      });
      o.chips = tl;
      o.hw = hw;
      var rh = [];
      for (var i = 0; i < tl.length; i += 2) {
        rh.push(Math.max(tl[i].length, tl[i + 1] ? tl[i + 1].length : 0) * (lh - 0.6) + 2.6);
      }
      o.rh = rh;
      if (tl.length)
        h1 +=
          8 +
          rh.reduce(function (a, b) {
            return a + b;
          }, 0);
      o.h1 = h1;
      var ap = richLines(doc, boldMarks(p.aplic), CW2, f - 0.3);
      o.ap = ap;
      var h2 = ap.length ? 8 + ap.length * (lh - 0.2) + 6 : 0;
      o.cert = [];
      if (certOk) {
        F("bold", f - 1.3);
        o.cert = [
          ["Norma", cm.norma],
          ["Emissão", cm.emi],
          ["Validade", cm.val + (venc ? " (vencido)" : "")],
        ]
          .filter(function (x) {
            return x[1];
          })
          .map(function (x) {
            return [x[0], doc.splitTextToSize(T(x[1]), CW2 - 8)];
          });
        o.ch =
          17 +
          o.cert.reduce(function (t, x) {
            return t + 4.2 + x[1].length * 3.6;
          }, 0);
        h2 += 8 + o.ch + 6;
      } else if (p.cs === "nao-obrigatoria") h2 += 8 + 16;
      if (p.ncm) h2 += 6 + 16;
      if (qrs.length && QR) h2 += 6 + QROWS * (QS + 12) + 4;
      o.h2 = h2;
      o.end = o.colTop + Math.max(o.h1, h2);
      return o;
    }
    var f = 9.8,
      ns = specs.length,
      nt = tags.length,
      P = plan(f, ns, nt);
    while (P.end > BOT && f > 7.4) {
      f -= 0.3;
      P = plan(f, ns, nt);
    }
    while (P.end > BOT && nt > 2) {
      nt--;
      P = plan(f, ns, nt);
    }
    while (P.end > BOT && ns > 3) {
      ns--;
      P = plan(f, ns, nt);
    }
    var lh = f * 0.5;
    drawRich(doc, P.desc, M, descTop, f, lh, ink);
    // coluna 1
    var y1 = P.colTop;
    if (P.sp.length) {
      head("Especificações", M, y1);
      y1 += 7;
      P.sp.forEach(function (r, i) {
        if (i % 2 === 0) {
          fill(soft);
          doc.rect(M, y1 - 0.4, CW1, r.h, "F");
        }
        var yy = y1 + lh - 1.4;
        F("normal", f - 1, mut);
        r.k.forEach(function (l, j) {
          doc.text(l, M + 2.5, yy + j * (lh - 0.6));
        });
        F("bold", f - 0.8, ink);
        r.v.forEach(function (l, j) {
          doc.text(l, M + KW, yy + j * (lh - 0.6));
        });
        y1 += r.h;
      });
      y1 += 6;
    }
    if (P.dm.length) {
      head("Medidas e peso", M, y1);
      y1 += 7;
      P.dm.forEach(function (r, i) {
        if (i % 2 === 0) {
          fill(soft);
          doc.rect(M, y1 - 0.4, CW1, r.h, "F");
        }
        var yy = y1 + lh - 1.4;
        F("normal", f - 1, mut);
        r.k.forEach(function (l, j) {
          doc.text(l, M + 2.5, yy + j * (lh - 0.6));
        });
        F("bold", f - 0.8, ink);
        r.v.forEach(function (l, j) {
          doc.text(l, M + KW, yy + j * (lh - 0.6));
        });
        y1 += r.h;
      });
      y1 += 6;
    }
    if (P.chips.length) {
      head("Destaques", M, y1);
      y1 += 8;
      P.rh.forEach(function (h, r) {
        [0, 1].forEach(function (cI) {
          var L = P.chips[r * 2 + cI];
          if (!L) return;
          var xx = M + cI * (P.hw + 6);
          fill(br);
          doc.circle(xx + 1.6, y1 - 1.2, 1.6, "F");
          doc.setDrawColor(255, 255, 255);
          doc.setLineWidth(0.35);
          doc.lines(
            [
              [0.55, 0.55],
              [1, -1.1],
            ],
            xx + 0.95,
            y1 - 1.2,
          );
          F("normal", f - 0.9, ink);
          L.forEach(function (l, j) {
            doc.text(l, xx + 5, y1 + j * (lh - 0.6));
          });
        });
        y1 += h;
      });
    }
    // coluna 2
    var x2 = M + CW1 + GAP,
      y2 = P.colTop;
    if (P.ap.length) {
      head("Aplicações", x2, y2);
      y2 = drawRich(doc, P.ap, x2, y2 + 8, f - 0.3, lh - 0.2, ink) + 5;
    }
    if (p.ncm) {
      head("Classificação fiscal", x2, y2);
      y2 += 6;
      fill(soft);
      doc.roundedRect(x2, y2, CW2, 10, 3, 3, "F");
      caps("NCM", x2 + 4, y2 + 6.3, 6.6, mut);
      F("bold", f - 0.4, ink);
      doc.text(T(p.ncm), x2 + 16, y2 + 6.5);
      y2 += 16;
    }
    if (certOk || p.cs === "nao-obrigatoria") {
      head("Certificação", x2, y2);
      y2 += 6;
      if (certOk) {
        var bh = P.ch;
        fill(venc ? [255, 246, 232] : tint);
        doc.roundedRect(x2, y2, CW2, bh, 3, 3, "F");
        fill(venc ? [176, 106, 0] : br);
        doc.circle(x2 + 6, y2 + 6.5, 3.4, "F");
        doc.setDrawColor(255, 255, 255);
        doc.setLineWidth(0.7);
        doc.lines(
          [
            [1.2, 1.2],
            [2.2, -2.4],
          ],
          x2 + 4.4,
          y2 + 6.5,
        );
        F("bold", f - 0.6, venc ? [150, 90, 0] : dk);
        doc.text(T(cm.num + (cm.rev ? "  ·  rev. " + cm.rev : "")), x2 + 11.5, y2 + 5.6);
        F("normal", 6.6, mut);
        doc.text(
          T(venc ? "Validade expirada: confira revisão mais nova" : "Certificado de conformidade INMETRO"),
          x2 + 11.5,
          y2 + 9.2,
        );
        var yy = y2 + 16;
        P.cert.forEach(function (x) {
          caps(x[0], x2 + 4, yy, 5.8, mut);
          yy += 3.9;
          F(x[0] === "Validade" ? "bold" : "normal", f - 1.3, venc && x[0] === "Validade" ? [160, 60, 0] : ink);
          x[1].forEach(function (l) {
            doc.text(l, x2 + 4, yy);
            yy += 3.6;
          });
          yy += 0.6;
        });
        y2 += bh + 6;
      } else {
        fill(soft);
        doc.roundedRect(x2, y2, CW2, 10, 3, 3, "F");
        F("normal", 7.8, mut);
        doc.text("Certificação não obrigatória", x2 + 4, y2 + 6.3);
        y2 += 16;
      }
    }
    if (qrs.length && QR) {
      head("Links", x2, y2);
      y2 += 6;
      var qs = QS,
        qx = x2,
        qn = 0;
      qrs.forEach(function (it) {
        if (qn && qn % QPR === 0) {
          qx = x2;
          y2 += qs + 12;
        }
        qn++;
        try {
          var q = QR(0, "M");
          q.addData(it[0]);
          q.make();
          var n = q.getModuleCount(),
            c = (qs - 4) / n;
          fill([255, 255, 255]);
          doc.setDrawColor(line[0], line[1], line[2]);
          doc.setLineWidth(0.3);
          doc.roundedRect(qx, y2, qs, qs, 2, 2, "FD");
          fill(ink);
          for (var i = 0; i < n; i++)
            for (var j = 0; j < n; j++)
              if (q.isDark(i, j)) doc.rect(qx + 2 + j * c, y2 + 2 + i * c, c + 0.02, c + 0.02, "F");
          doc.link(qx, y2, qs, qs, { url: it[0] });
          F("bold", 7, ink);
          doc.textWithLink(T(it[1]), qx + qs / 2 - doc.getTextWidth(T(it[1])) / 2, y2 + qs + 4, { url: it[0] });
          F("normal", 6, mut);
          var lk = "Clique ou escaneie";
          doc.textWithLink(lk, qx + qs / 2 - doc.getTextWidth(lk) / 2, y2 + qs + 7.4, { url: it[0] });
          qx += qs + QG;
        } catch (e) {}
      });
    }
    // rodapé
    var dt = new Date().toLocaleDateString("pt-BR");
    doc.setDrawColor(line[0], line[1], line[2]);
    doc.setLineWidth(0.25);
    doc.line(M, H - 13, W - M, H - 13);
    F("normal", 6.4, mut);
    doc.text(
      T(
        "ILUMI · Ficha técnica gerada em " +
          dt +
          ". Imagens ilustrativas; dados sujeitos a alteração sem aviso prévio.",
      ),
      M,
      H - 8.5,
      { maxWidth: W - 2 * M - 30 },
    );
    F("bold", 6.8, dk);
    doc.text(T("Cód. " + p.c), W - M, H - 8.5, { align: "right" });
  }
  function fichaPdf(codes, btn) {
    if (!Array.isArray(codes)) codes = [codes];
    var ps = codes
      .map(function (c) {
        return BY.get(c);
      })
      .filter(Boolean);
    if (!ps.length) return;
    var go =
      ps.length > 80
        ? ask({
            title: "Gerar " + ps.length + " fichas em um PDF?",
            text: "Com muitos produtos o PDF pode demorar um pouco para ficar pronto (uma página por produto).",
            ok: "Gerar PDF",
          })
        : Promise.resolve(true);
    go.then(function (ok) {
      if (!ok) return;
      ps.forEach(function (p) {
        track(p.c, "exports");
      });
      var setLbl = function (t) {
        if (!btn) return;
        if (btn.classList.contains("mat")) {
          var sm = btn.querySelector("small");
          if (sm) sm.textContent = t;
        } else btn.innerHTML = ic("dl") + t;
      };
      if (btn) {
        btn.disabled = true;
        btn.dataset.lbl = btn.innerHTML;
      }
      setLbl("Gerando PDF…");
      var restore = function () {
        if (btn) {
          btn.disabled = false;
          btn.innerHTML = btn.dataset.lbl;
        }
      };
      Promise.all([loadJsPDF(), pngData(LOGO_W, 4000), loadQR(), loadPdfFonts()])
        .then(function (r) {
          var J = r[0],
            lg = r[1],
            QR = r[2];
          return mapLimit(ps, 4, productPhoto, function (d, n) {
            if (n > 1) setLbl("Fotos " + d + "/" + n + "…");
          }).then(function (phs) {
            var doc = new J({ unit: "mm", format: "a4", compress: true });
            pdfFonts(doc);
            ps.forEach(function (p, i) {
              if (i) doc.addPage();
              drawFicha(doc, p, phs[i], lg, QR);
            });
            var nf = phs.filter(function (x) {
              return !x;
            }).length;
            var name =
              ps.length === 1
                ? "ficha-tecnica-" + String(ps[0].c).replace(/[^\w-]+/g, "-") + ".pdf"
                : "fichas-tecnicas-ilumi-" + ps.length + "-produtos.pdf";
            return saveFile(name, doc.output("blob")).then(function (ok) {
              restore();
              if (ok)
                toast(
                  ps.length === 1
                    ? nf
                      ? "Ficha técnica baixada (sem foto: o Google Drive não liberou a imagem para o PDF)."
                      : "Ficha técnica baixada."
                    : ps.length + " fichas baixadas em um PDF" + (nf ? " (" + nf + " sem foto)." : "."),
                );
            });
          });
        })
        .catch(function (e) {
          restore();
          toast((e && e.message) || "Não foi possível gerar o PDF.");
        });
    });
  }

  function closeProduct(silent) {
    var w = $("#sw");
    if (!w) return;
    var r = w._ret;
    w.remove();
    if (!$("#layer").children.length) document.body.style.overflow = "";
    if (!silent) {
      S.p = null;
      pushState(false);
    }
    if (r && document.body.contains(r))
      try {
        r.focus({ preventScroll: true });
      } catch (e) {}
  }
  function stepProduct(d) {
    var p = BY.get(S.p),
      i = LIST.indexOf(p) + d;
    if (LIST[i]) openProduct(LIST[i].c, "nav");
  }

  /* ===================== minha seleção ===================== */
  function buildMsg() {
    var ps = selProducts(),
      m = SEL.mats,
      L = ["Olá! Seguem os materiais dos produtos solicitados:", ""];
    ps.forEach(function (p) {
      L.push("• " + p.c + " - " + p.n);
    });
    function sec(one, many, items, fn) {
      if (!items.length) return;
      L.push("", (items.length === 1 ? one : many) + ":");
      var g = {},
        o = [];
      items.forEach(function (p) {
        var u = fn(p);
        if (!g[u]) {
          g[u] = [];
          o.push(u);
        }
        g[u].push(p.c);
      });
      o.forEach(function (u) {
        L.push(g[u].join(", ") + ": " + u);
      });
    }
    if (m.img)
      sec(
        "Imagem",
        "Imagens",
        ps.filter(function (p) {
          return p.i;
        }),
        function (p) {
          return p.i;
        },
      );
    if (m.cert)
      sec(
        "Certificado",
        "Certificados",
        ps.filter(function (p) {
          return p.cs === "link";
        }),
        function (p) {
          return p.ce;
        },
      );
    if (m.ficha)
      sec(
        "Ficha técnica",
        "Fichas técnicas",
        ps.filter(function (p) {
          return isUrl(p.ficha);
        }),
        function (p) {
          return p.ficha;
        },
      );
    return L.join("\n");
  }
  function renderSelection() {
    var ps = selProducts(),
      n = ps.length,
      m = SEL.mats;
    if (!SEL.dirty) SEL.msg = buildMsg();
    var av = {
      img: ps.filter(function (p) {
        return p.i;
      }).length,
      cert: ps.filter(function (p) {
        return p.cs === "link";
      }).length,
      ficha: ps.filter(function (p) {
        return isUrl(p.ficha);
      }).length,
      info: ps.filter(function (p) {
        return p.sp.length;
      }).length,
    };
    function mrow(k, l) {
      return (
        '<label class="mrow"><input type="checkbox" data-m="' +
        k +
        '"' +
        (m[k] ? " checked" : "") +
        "> " +
        l +
        "<small>" +
        av[k] +
        " de " +
        n +
        "</small></label>"
      );
    }
    var rows = ps
      .map(function (p) {
        return (
          '<div class="row" style="' +
          lcStyle(p.linha) +
          '"><button class="th" data-act="open" data-c="' +
          esc(p.c) +
          '" aria-label="Abrir ' +
          esc(p.c) +
          '">' +
          imgHtml(p) +
          "</button>" +
          '<div class="info"><button class="t" data-act="open" data-c="' +
          esc(p.c) +
          '"><div class="code">' +
          esc(p.c) +
          '</div><p class="nm">' +
          esc(p.n) +
          '</p></button><div class="tags">' +
          lineTag(p) +
          (p.i ? '<span class="tag">Foto</span>' : '<span class="tag off">Sem foto</span>') +
          (certTag(p) || '<span class="tag off">Sem certificado</span>') +
          "</div></div>" +
          '<button class="ibtn" data-act="pick" data-c="' +
          esc(p.c) +
          '" aria-label="Remover ' +
          esc(p.c) +
          ' da seleção">' +
          ic("trash") +
          "</button></div>"
        );
      })
      .join("");
    $("#app").innerHTML =
      '<section class="selv' +
      (n ? "" : " empty1") +
      '"><div><h1>Minha seleção</h1><p class="sub">' +
      (n
        ? n +
          (n === 1 ? " produto selecionado." : " produtos selecionados.") +
          " Escolha os materiais ao lado e envie ou exporte."
        : "Nenhum produto selecionado ainda.") +
      "</p>" +
      (n
        ? '<div class="rows">' +
          rows +
          '</div><p style="margin-top:16px"><button class="btn btn-g btn-sm" data-act="clear">' +
          ic("trash") +
          "Limpar seleção</button></p>"
        : '<div class="empty"><h2>Selecione produtos no catálogo</h2><p>Use o botão + de cada produto para adicioná-lo aqui.</p><a class="btn btn-p" href="#/catalogo" style="margin-top:12px">Ir para o catálogo</a></div>') +
      "</div>" +
      (n
        ? '<aside class="panel"><div><h2>O que enviar</h2>' +
          mrow("img", "Imagens") +
          mrow("cert", "Certificados") +
          mrow("ficha", "Fichas técnicas (arquivo)") +
          mrow("info", "Dados técnicos (no Excel)") +
          "</div>" +
          '<div class="acts"><button class="btn btn-p" data-act="xlsx">' +
          ic("sheet") +
          'Exportar Excel</button><button class="btn btn-g" data-act="pdfsel">' +
          ic("doc") +
          "Fichas em PDF (" +
          n +
          ")</button></div>" +
          '<div class="field"><label for="ph">WhatsApp do cliente (opcional)</label><input id="ph" type="tel" autocomplete="tel" name="whatsapp" inputmode="tel" placeholder="(19) 99999-9999" value="' +
          esc(SEL.phone) +
          '"><small>Sem número, o WhatsApp pergunta para quem enviar.</small></div>' +
          '<div class="field"><label for="msg">Mensagem</label><textarea id="msg" style="min-height:190px">' +
          esc(SEL.msg) +
          '</textarea><small id="msgHint">Você pode editar o texto antes de enviar.</small></div>' +
          '<div class="acts"><a class="btn wa" id="waLink" target="_blank" rel="noopener" data-act="wa">' +
          ic("wa") +
          'Enviar no WhatsApp</a><button class="btn btn-g" data-act="copymsg">' +
          ic("copy") +
          "Copiar mensagem</button></div></aside>"
        : "") +
      "</section>" +
      footer();
    updWa();
  }
  function updWa() {
    var a = $("#waLink");
    if (!a) return;
    a.href = waUrl(SEL.msg, SEL.phone);
    var h = $("#msgHint");
    if (h) {
      var long = encodeURIComponent(SEL.msg).length > 1900;
      h.className = long ? "w" : "";
      h.textContent = long
        ? "Mensagem longa: se o WhatsApp cortar, use “Copiar mensagem” e cole na conversa."
        : "Você pode editar o texto antes de enviar.";
    }
  }
  function xlsxExport() {
    var ps = selProducts();
    if (!ps.length) return;
    var m = SEL.mats,
      head = ["Código", "Produto", "NCM", "Linha", "Família", "Categoria"],
      extra = [];
    if (m.info) {
      head.push("Unidade", "Descrição", "Características", "Aplicações");
      D.campos.forEach(function (f, i) {
        if (
          ps.some(function (p) {
            return p.sp.some(function (x) {
              return x[0] === i;
            });
          })
        )
          extra.push(i);
      });
      extra.forEach(function (i) {
        head.push(specHeader(i));
      });
    }
    if (m.img) head.push("Link da imagem");
    if (m.cert) head.push("Link do certificado");
    if (m.ficha) head.push("Link da ficha técnica");
    var rows = ps.map(function (p) {
      var r = [p.c, p.n, p.ncm || "", p.linha, p.familia, p.categoria];
      if (m.info) {
        r.push(p.unidade, p.desc, p.carac, p.aplic);
        extra.forEach(function (i) {
          var x = p.sp.filter(function (y) {
            return y[0] === i;
          })[0];
          r.push(x ? x[1] : "");
        });
      }
      if (m.img) r.push(p.i || "Não cadastrado");
      if (m.cert) r.push(p.cs === "link" ? p.ce : p.ct || "Não cadastrado");
      if (m.ficha) r.push(p.ficha || "Não cadastrado");
      return r;
    });
    ps.forEach(function (p) {
      track(p.c, "exports");
    });
    writeXlsx("selecao-produtos-ilumi-" + new Date().toISOString().slice(0, 10) + ".xlsx", "Seleção", head, rows);
  }
  function writeXlsx(name, sheet, head, rows) {
    return loadXLSX()
      .then(function (X) {
        var ws = X.utils.aoa_to_sheet([head].concat(rows));
        ws["!cols"] = head.map(function (h, i) {
          return {
            wch: /Produto|Descri|Caracter|Aplica/.test(h)
              ? 48
              : /Link/.test(h)
                ? 46
                : Math.max(10, Math.min(26, h.length + 2)),
          };
        });
        var wb = X.utils.book_new();
        X.utils.book_append_sheet(wb, ws, sheet);
        var buf = X.write(wb, { type: "array", bookType: "xlsx" });
        return saveFile(
          name,
          new Blob([buf], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" }),
        );
      })
      .catch(function (e) {
        toast(e.message || "Não foi possível gerar o Excel.");
      });
  }

  /* ===================== diálogos da página ===================== */
  function ask(o) {
    return new Promise(function (res) {
      var w = document.createElement("div");
      w.className = "sw";
      w.style.zIndex = 90;
      w.innerHTML =
        '<div class="mod" role="alertdialog" aria-modal="true" aria-labelledby="askT"><h2 id="askT">' +
        esc(o.title) +
        '</h2><p class="lead2">' +
        esc(o.text) +
        '</p><div class="mfoot" style="position:static;margin:20px 0 0;padding:0;border:0"><button class="btn btn-g" data-k="0">Cancelar</button><button class="btn ' +
        (o.danger ? "btn-x" : "btn-p") +
        '" data-k="1">' +
        esc(o.ok || "Confirmar") +
        "</button></div></div>";
      function done(v) {
        w.remove();
        if (!$("#layer").children.length) document.body.style.overflow = "";
        res(v);
      }
      w.addEventListener("click", function (e) {
        var b = e.target.closest("[data-k]");
        if (b) {
          e.stopPropagation();
          done(b.dataset.k === "1");
        } else if (e.target === w) done(false);
      });
      w.addEventListener("keydown", function (e) {
        if (e.key === "Escape") {
          e.stopPropagation();
          done(false);
        }
      });
      $("#layer").appendChild(w);
      document.body.style.overflow = "hidden";
      $('[data-k="0"]', w).focus();
    });
  }
  function busy(on, txt) {
    var b = $("#busy");
    if (!on) {
      if (b) b.remove();
      return;
    }
    if (!b) {
      b = document.createElement("div");
      b.id = "busy";
      b.className = "busy";
      document.body.appendChild(b);
    }
    b.innerHTML = '<div><span class="spin"></span>' + esc(txt || "Salvando…") + "</div>";
  }

  /* ===================== publicar (somente quem pode editar) ===================== */
  function gz(str) {
    return new Response(new Blob([str]).stream().pipeThrough(new CompressionStream("gzip")))
      .arrayBuffer()
      .then(function (b) {
        var u = new Uint8Array(b),
          s = "",
          i;
        for (i = 0; i < u.length; i += 32768) s += String.fromCharCode.apply(null, u.subarray(i, i + 32768));
        return btoa(s);
      });
  }
  function gunzip(b64) {
    var bin = atob(b64),
      u = new Uint8Array(bin.length);
    for (var i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i);
    return new Response(new Blob([u]).stream().pipeThrough(new DecompressionStream("gzip"))).text();
  }
  function buildDoc() {
    var css = document.getElementById("bp-css").textContent,
      app = document.getElementById("bp-app").textContent;
    return gz(JSON.stringify(D)).then(function (b64) {
      return (
        SKEL_OPEN +
        PAGE_HEAD +
        '<style id="bp-css">' +
        css +
        '</style><div id="root"></div><script id="bp-data">window.__BP_GZ="' +
        b64 +
        '";<' +
        '/script><script id="bp-app">' +
        app +
        "<" +
        "/script></body></html>"
      );
    });
  }
  /* ===================== salvamento direto no servidor (salvar.php) ===================== */
  var SRV = { ok: null, base: "", info: null, chunk: 1500000 };
  function srvUrl(q) {
    return "salvar.php" + (q || "");
  }
  function srvBytes(v) {
    var m = /^\s*(\d+(?:\.\d+)?)\s*([KMG]?)/i.exec(String(v || ""));
    if (!m) return 0;
    return +m[1] * { "": 1, K: 1024, M: 1048576, G: 1073741824 }[m[2].toUpperCase()];
  }
  function srvPing() {
    if (ART || !/^https?:$/.test(location.protocol)) {
      SRV.ok = false;
      return Promise.resolve(false);
    }
    if (SRV.ok !== null) return Promise.resolve(SRV.ok);
    return fetch(srvUrl("?acao=ping"), { cache: "no-store", credentials: "same-origin" })
      .then(function (r) {
        return r.ok ? r.json() : null;
      })
      .then(function (j) {
        SRV.ok = !!(j && j.ok && j.gravavel);
        SRV.info = j;
        if (j) {
          var lim = Math.min(srvBytes(j.limite_envio) || 2097152, srvBytes(j.limite_post) || 8388608);
          SRV.chunk = Math.max(262144, Math.min(8388608, Math.floor(lim * 0.75)));
        }
        return SRV.ok;
      })
      .catch(function () {
        SRV.ok = false;
        return false;
      });
  }
  function srvPost(fd) {
    return fetch(srvUrl(), { method: "POST", body: fd, credentials: "same-origin", cache: "no-store" }).then(
      function (r) {
        return r
          .json()
          .catch(function () {
            return { ok: false, erro: "http" + r.status };
          })
          .then(function (j) {
            j.status = r.status;
            return j;
          });
      },
    );
  }
  function srvLogin(u, pw) {
    var fd = new FormData();
    fd.append("acao", "login");
    fd.append("u", u);
    fd.append("pw", pw);
    return srvPost(fd).catch(function () {
      return { ok: false, erro: "rede" };
    });
  }
  function askPw() {
    return new Promise(function (res) {
      var w = document.createElement("div");
      w.className = "sw";
      w.style.zIndex = 95;
      w.innerHTML =
        '<form class="mod" role="dialog" aria-modal="true" aria-labelledby="apT" novalidate><h2 id="apT">Confirme sua senha</h2><p class="lead2">Para salvar no site, confirme a senha do login ' +
        esc(sessionUser() || "") +
        '. Isso acontece quando você fica muito tempo sem salvar.</p><div class="field"><label for="apP">Senha</label><input id="apP" type="password" autocomplete="current-password"><span class="msg" hidden></span></div><div class="mfoot" style="position:static;margin:20px 0 0;padding:0;border:0"><button type="button" class="btn btn-g" data-k="0">Cancelar</button><button type="submit" class="btn btn-p">Confirmar e salvar</button></div></form>';
      function done(v) {
        w.remove();
        if (!$("#layer").children.length) document.body.style.overflow = "";
        res(v);
      }
      w.addEventListener("click", function (e) {
        if (e.target.closest('[data-k="0"]')) done(false);
      });
      w.addEventListener("keydown", function (e) {
        if (e.key === "Escape") {
          e.stopPropagation();
          done(false);
        }
      });
      $("form", w).addEventListener("submit", function (e) {
        e.preventDefault();
        var i = $("#apP", w),
          m = $(".msg", w),
          b = $("button[type=submit]", w);
        b.disabled = true;
        srvLogin(sessionUser() || "", i.value).then(function (j) {
          b.disabled = false;
          if (j.ok) return done(true);
          m.hidden = false;
          m.textContent = j.erro === "bloqueado" ? "Muitas tentativas. Aguarde alguns minutos." : "Senha incorreta.";
          i.value = "";
          i.focus();
        });
      });
      $("#layer").appendChild(w);
      document.body.style.overflow = "hidden";
      $("#apP", w).focus();
    });
  }
  function srvUpload(path, blob) {
    var n = Math.max(1, Math.ceil(blob.size / SRV.chunk)),
      i = 0;
    function next() {
      if (i >= n) return Promise.resolve();
      var fd = new FormData();
      fd.append("acao", "arquivo");
      fd.append("caminho", path);
      fd.append("parte", String(i));
      fd.append("total", String(n));
      fd.append("dados", blob.slice(i * SRV.chunk, (i + 1) * SRV.chunk), "parte");
      if (n > 1) busy(true, "Enviando " + path.split("/").pop() + "… " + Math.round((i / n) * 100) + "%");
      return srvPost(fd).then(function (j) {
        if (j.status === 401) throw { code: "login" };
        if (!j.ok) throw { code: "arquivo " + path.split("/").pop() + " (" + (j.erro || j.status) + ")" };
        i++;
        return next();
      });
    }
    return next();
  }
  function srvSave(h, files) {
    var up = [],
      del = [];
    Object.keys(files || {}).forEach(function (k) {
      (files[k] ? up : del).push(k);
    });
    return up
      .reduce(function (pr, k) {
        return pr.then(function () {
          busy(true, "Enviando " + k.split("/").pop() + "…");
          var f = files[k];
          return srvUpload(k, f instanceof Blob ? f : new Blob([f]));
        });
      }, Promise.resolve())
      .then(function () {
        var fd = new FormData();
        fd.append("acao", "salvar");
        fd.append("base", SRV.base);
        fd.append("apagar", JSON.stringify(del));
        fd.append("index", new Blob([h], { type: "text/html" }), "index.html");
        busy(true, "Salvando no site…");
        return srvPost(fd);
      })
      .then(
        function (j) {
          if (j.ok) {
            SRV.base = j.atualizadoEm || (D.meta && D.meta.atualizadoEm) || "";
            return "ok";
          }
          if (j.status === 401) return "login";
          if (j.status === 409) return "conflito";
          return "erro: " + (j.erro || j.status);
        },
        function (e) {
          return e && e.code === "login" ? "login" : "erro: " + ((e && e.code) || "sem conexão");
        },
      );
  }
  function srvPublish(msg, hash, files) {
    D.meta = D.meta || {};
    D.meta.atualizadoEm = new Date().toISOString();
    busy(true, "Salvando no site…");
    return buildDoc()
      .then(function (h) {
        h = h.replace(SKEL_OPEN + PAGE_HEAD, SITE_HEAD);
        var tenta = function () {
          return srvSave(h, files).then(function (r) {
            if (r !== "login") return r;
            busy(false);
            return askPw().then(function (ok) {
              if (!ok) return "cancel";
              busy(true, "Salvando no site…");
              return tenta();
            });
          });
        };
        return tenta();
      })
      .then(function (r) {
        busy(false);
        if (r === "ok") {
          $("#layer").innerHTML = "";
          document.body.style.overflow = "";
          PEND = null;
          join();
          applyTheme();
          renderTop();
          lastView = null;
          try {
            history.replaceState(null, "", hash || toHash());
          } catch (e) {}
          route(false);
          toast(msg + " Salvo no site: já está valendo para todos.", 5000);
          return true;
        }
        if (r === "conflito") {
          toast(
            "Outra pessoa salvou uma versão mais nova do site depois que você abriu a página. Recarregue (F5) e refaça a alteração; nada foi perdido no site.",
            10000,
          );
          return false;
        }
        if (r === "cancel") {
          toast("Nada foi salvo no site.", 4000);
          return false;
        }
        SRV.ok = false;
        toast(
          "Não consegui salvar direto no site (" + r + "). Vou baixar o index.html para você substituir manualmente.",
          8000,
        );
        return publish(msg, hash, files);
      });
  }
  /* ===================== salvamento no GitHub (site publicado pelo GitHub Pages) ===================== */
  function ghCfg() {
    var g = D && D.gh;
    if (!g || !g.o || !g.r) return null;
    var h = location.hostname.toLowerCase();
    if (window.__BP_GH || /\.github\.io$/.test(h) || (g.dom && h === String(g.dom).toLowerCase())) return g;
    return null;
  }
  function ghOn() {
    return !ART && /^https?:$/.test(location.protocol) && !!ghCfg();
  }
  function ghTok() {
    try {
      return localStorage.getItem("bp_ghtok") || "";
    } catch (e) {
      return "";
    }
  }
  function ghTokSet(t) {
    try {
      if (t) localStorage.setItem("bp_ghtok", t);
      else localStorage.removeItem("bp_ghtok");
    } catch (e) {}
  }
  function ghApi(path, opt) {
    var g = ghCfg();
    opt = opt || {};
    var h = Object.assign(
      {
        Authorization: "Bearer " + ghTok(),
        Accept: "application/vnd.github+json",
        "X-GitHub-Api-Version": "2022-11-28",
      },
      opt.headers || {},
    );
    return fetch("https://api.github.com/repos/" + g.o + "/" + g.r + path, {
      method: opt.method || "GET",
      headers: h,
      body: opt.body,
      cache: "no-store",
    });
  }
  function ghAskTok() {
    return new Promise(function (res) {
      var g = ghCfg();
      var w = document.createElement("div");
      w.className = "sw";
      w.style.zIndex = 95;
      w.innerHTML =
        '<form class="mod" role="dialog" aria-modal="true" aria-labelledby="ghT" novalidate><h2 id="ghT">Chave do GitHub</h2><p class="lead2">Para salvar, o painel precisa da chave de acesso do GitHub (repositório ' +
        esc(g.o + "/" + g.r) +
        "). Ela fica guardada só neste navegador.</p>" +
        '<div class="field"><label for="ghK">Chave (começa com github_pat_)</label><input id="ghK" type="password" autocomplete="off" spellcheck="false"><span class="msg" hidden></span><small>Gere em github.com › Settings › Developer settings › Fine-grained tokens, só para este repositório, com Contents: Read and write.</small></div>' +
        '<div class="mfoot" style="position:static;margin:20px 0 0;padding:0;border:0"><button type="button" class="btn btn-g" data-k="0">Cancelar</button><button type="submit" class="btn btn-p">Salvar chave e publicar</button></div></form>';
      function done(v) {
        w.remove();
        if (!$("#layer").children.length) document.body.style.overflow = "";
        res(v);
      }
      w.addEventListener("click", function (e) {
        if (e.target.closest('[data-k="0"]')) done(false);
      });
      w.addEventListener("keydown", function (e) {
        if (e.key === "Escape") {
          e.stopPropagation();
          done(false);
        }
      });
      $("form", w).addEventListener("submit", function (e) {
        e.preventDefault();
        var i = $("#ghK", w),
          m = $(".msg", w),
          b = $("button[type=submit]", w),
          t = i.value.trim();
        if (!t) {
          m.hidden = false;
          m.textContent = "Cole a chave.";
          return;
        }
        b.disabled = true;
        var old = ghTok();
        ghTokSet(t);
        ghApi("")
          .then(function (r) {
            return r.ok ? r.json() : null;
          })
          .then(function (j) {
            b.disabled = false;
            if (j && j.permissions && j.permissions.push) return done(true);
            ghTokSet(old);
            m.hidden = false;
            m.textContent = j
              ? "Essa chave não tem permissão de escrita neste repositório."
              : "Chave inválida ou sem acesso a este repositório.";
            i.focus();
          })
          .catch(function () {
            b.disabled = false;
            ghTokSet(old);
            m.hidden = false;
            m.textContent = "Não consegui falar com o GitHub. Confira a internet.";
          });
      });
      $("#layer").appendChild(w);
      document.body.style.overflow = "hidden";
      $("#ghK", w).focus();
    });
  }
  function ghB64(str) {
    return new Promise(function (res, rej) {
      var fr = new FileReader();
      fr.onload = function () {
        res(String(fr.result).replace(/^data:[^,]*,/, ""));
      };
      fr.onerror = rej;
      fr.readAsDataURL(new Blob([str], { type: "text/html" }));
    });
  }
  function ghRemote() {
    var g = ghCfg(),
      f = g.f || "index.html";
    return ghApi("/contents/" + f + "?ref=" + encodeURIComponent(g.b || "main"))
      .then(function (r) {
        if (r.status === 401 || r.status === 403) throw { code: "tok" };
        if (r.status === 404) return { sha: null, base: "" };
        if (!r.ok) throw { code: "http" + r.status };
        return r.json();
      })
      .then(function (j) {
        if (!j.sha) return j;
        return ghApi("/contents/" + f + "?ref=" + encodeURIComponent(g.b || "main"), {
          headers: { Accept: "application/vnd.github.raw" },
        })
          .then(function (r) {
            return r.text();
          })
          .then(function (t) {
            var m = /__BP_GZ="([A-Za-z0-9+\/=]+)"/.exec(t);
            if (!m) return { sha: j.sha, base: "" };
            return gunzip(m[1]).then(
              function (js) {
                var d = JSON.parse(js);
                return { sha: j.sha, base: (d.meta || {}).atualizadoEm || "" };
              },
              function () {
                return { sha: j.sha, base: "" };
              },
            );
          });
      });
  }
  function ghSave(h, msg) {
    var g = ghCfg();
    return ghRemote().then(
      function (rem) {
        if (rem.base && SRV.base && rem.base !== SRV.base) return "conflito";
        return ghB64(h).then(function (b64) {
          var body = {
            message: "Painel: " + String(msg || "atualização").slice(0, 120) + " (" + (sessionUser() || "admin") + ")",
            content: b64,
            branch: g.b || "main",
          };
          if (rem.sha) body.sha = rem.sha;
          return ghApi("/contents/" + (g.f || "index.html"), {
            method: "PUT",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(body),
          }).then(function (r) {
            if (r.ok) return "ok";
            if (r.status === 401 || r.status === 403) return "tok";
            if (r.status === 409 || r.status === 422) return "conflito";
            return "erro: GitHub " + r.status;
          });
        });
      },
      function (e) {
        return e && e.code === "tok" ? "tok" : "erro: " + ((e && e.code) || "sem conexão");
      },
    );
  }
  function ghPublish(msg, hash, files) {
    if (
      files &&
      Object.keys(files).some(function (k) {
        return files[k];
      })
    ) {
      toast(
        "Com o site no GitHub, PDFs e PowerPoints entram por link do Google Drive: use o campo “Link do Google Drive”.",
        9000,
      );
      return Promise.resolve(false);
    }
    D.meta = D.meta || {};
    D.meta.atualizadoEm = new Date().toISOString();
    var tenta = function () {
      if (!ghTok())
        return ghAskTok().then(function (ok) {
          return ok ? tenta() : "cancel";
        });
      busy(true, "Salvando no GitHub…");
      return buildDoc()
        .then(function (h) {
          h = h.replace(SKEL_OPEN + PAGE_HEAD, SITE_HEAD);
          return ghSave(h, msg);
        })
        .then(function (r) {
          if (r !== "tok") return r;
          busy(false);
          ghTokSet("");
          toast("A chave do GitHub não funcionou. Cole uma chave válida.", 6000);
          return tenta();
        });
    };
    return tenta().then(function (r) {
      busy(false);
      if (r === "ok") {
        SRV.base = D.meta.atualizadoEm;
        $("#layer").innerHTML = "";
        document.body.style.overflow = "";
        PEND = null;
        join();
        applyTheme();
        renderTop();
        lastView = null;
        try {
          history.replaceState(null, "", hash || toHash());
        } catch (e) {}
        route(false);
        toast(msg + " Salvo no GitHub: o site atualiza para todos em 1 a 2 minutos.", 6000);
        return true;
      }
      if (r === "conflito") {
        toast(
          "Houve uma atualização mais nova no site depois que você abriu a página. Recarregue (F5) e refaça a alteração; nada foi perdido.",
          10000,
        );
        return false;
      }
      if (r === "cancel") {
        toast("Nada foi salvo.", 4000);
        return false;
      }
      toast("Não consegui salvar no GitHub (" + r + "). Tente de novo em instantes.", 8000);
      return false;
    });
  }
  function publish(msg, hash, files) {
    if (!ADMIN) return Promise.resolve(false);
    if (ghOn()) return ghPublish(msg, hash, files);
    if (!ART && SRV.ok) return srvPublish(msg, hash, files);
    var hasF = files && Object.keys(files).length;
    if (!ART) {
      /* arquivo aberto fora do claude.ai: aplica aqui e baixa o HTML atualizado */
      D.meta = D.meta || {};
      D.meta.atualizadoEm = new Date().toISOString();
      return buildDoc()
        .then(function (h) {
          h = h.replace(SKEL_OPEN + PAGE_HEAD, SITE_HEAD);
          var list = [["index.html", new Blob([h], { type: "text/html" })]];
          Object.keys(files || {}).forEach(function (k) {
            if (files[k]) list.push([k.split("/").pop(), files[k]]);
          });
          return list.reduce(function (pr, f) {
            return pr
              .then(function () {
                return saveFile(f[0], f[1]);
              })
              .then(function () {
                return new Promise(function (r) {
                  setTimeout(r, 700);
                });
              });
          }, Promise.resolve());
        })
        .then(function () {
          $("#layer").innerHTML = "";
          document.body.style.overflow = "";
          PEND = null;
          join();
          applyTheme();
          renderTop();
          lastView = null;
          try {
            history.replaceState(null, "", hash || toHash());
          } catch (e) {}
          route(false);
          var ex = Object.keys(files || {}).map(function (k) {
            var d = k.replace(/[^\/]*$/, "");
            return files[k] ? "envie " + k.split("/").pop() + " para a pasta " + d : "apague " + k + " do site";
          });
          toast(
            msg +
              " Baixei o index.html atualizado: substitua o arquivo do site" +
              (ex.length ? " e " + ex.join("; ") : "") +
              ".",
            12000,
          );
          return true;
        });
    }
    D.meta = D.meta || {};
    D.meta.atualizadoEm = new Date().toISOString();
    busy(true, "Publicando alterações…");
    SS.set("bp_after", { msg: msg, hash: hash || toHash() });
    return buildDoc()
      .then(function (h) {
        /* forma de arquivos: preserva os arquivos publicados junto com a página (treinamento e PDFs) */ var F =
          Object.assign({ "index.html": h }, files || {});
        return ART.publish(F).then(
          function () {
            setTimeout(function () {
              location.reload();
            }, 400);
          },
          function (e) {
            if (e && !hasF && (e.code === "capability_disabled" || e.code === "invalid_request")) return ART.publish(h);
            throw e;
          },
        );
      })
      .then(function () {
        busy(true, "Publicado. Recarregando…");
        return true;
      })
      .catch(function (e) {
        SS.del("bp_after");
        busy(false);
        var c = e && e.code;
        if (c === "conflict")
          toast(
            "Outra pessoa publicou uma versão mais nova. A página vai recarregar com ela; refaça sua alteração.",
            6000,
          );
        else if (
          c === "not_writer" ||
          c === "not_granted" ||
          c === "consent_required" ||
          c === "not_declared" ||
          c === "capability_disabled"
        ) {
          WRITER = false;
          writerNote();
          toast(
            "Não foi possível salvar: sua conta no claude.ai tem só acesso de leitura a este link. Peça ao responsável o acesso de edição.",
            7000,
          );
        } else if (c === "too_large")
          toast("O catálogo ficou grande demais para salvar. Remova itens ou fale com o responsável.", 6000);
        else if (c === "rate_limited") toast("Muitas publicações seguidas. Aguarde um minuto e tente de novo.", 5000);
        else toast("Não foi possível publicar agora. Tente de novo em instantes.", 5000);
        return false;
      });
  }

  /* ===================== painel administrativo ===================== */
  var BASES = {
    imagens: { t: "Base de Imagens", d: "Código, produto e link da imagem no Google Drive.", file: "base-imagens" },
    certificados: {
      t: "Base de Certificados",
      d: "Código, produto e link do certificado no Google Drive, ou a observação (ex.: certificação não obrigatória).",
      file: "base-certificados",
    },
    tudo: {
      t: "Planilha geral de produtos",
      d: "Todos os produtos em uma planilha só: dados, especificações e links de imagem, certificado e ficha.",
      file: "planilha-geral-produtos",
    },
    produtos: {
      t: "Base de Produtos",
      d: "Código, nome, linha, família, categoria, descrições e todas as especificações técnicas.",
      file: "base-produtos",
    },
  };
  function specHeader(i) {
    var f = D.campos[i];
    return (f.g ? f.g + " - " : "") + f.l + (f.u ? " " + f.u : "");
  }
  var PROD_COLS = [
    ["c", "Código"],
    ["n", "Produto"],
    ["linha", "Linha"],
    ["familia", "Família"],
    ["categoria", "Categoria"],
    ["situacao", "Situação"],
    ["unidade", "Unidade"],
    ["desc", "Descrição"],
    ["carac", "Características"],
    ["aplic", "Aplicações"],
    ["ficha", "Link da ficha técnica"],
  ];
  function nameOf(c) {
    var p = BY.get(c);
    return p ? p.n : "";
  }
  function exportBase(kind) {
    var stamp = new Date().toISOString().slice(0, 10),
      head,
      rows;
    if (kind === "imagens") {
      var im = {};
      D.imagens.forEach(function (r) {
        im[r.c] = r.url;
      });
      head = ["Código", "Produto", "Link da imagem"];
      rows = D.produtos.map(function (p) {
        return [p.c, p.n, im[p.c] || ""];
      });
      D.imagens.forEach(function (r) {
        if (!BY.has(r.c)) rows.push([r.c, "", r.url]);
      });
    } else if (kind === "certificados") {
      var ce = {};
      D.certificados.forEach(function (r) {
        ce[r.c] = r;
      });
      head = ["Código", "Produto", "Link do certificado", "Observação"].concat(
        CERT_X.map(function (k) {
          return k[1];
        }),
      );
      var cxv = function (r) {
        return CERT_X.map(function (k) {
          return r[k[0]] || "";
        });
      };
      rows = D.produtos.map(function (p) {
        var r = ce[p.c] || {};
        return [p.c, p.n, r.url || "", r.obs || ""].concat(cxv(r));
      });
      D.certificados.forEach(function (r) {
        if (!BY.has(r.c)) rows.push([r.c, "", r.url || "", r.obs || ""].concat(cxv(r)));
      });
    } else {
      var all = kind === "tudo",
        im2 = {},
        ce2 = {};
      if (all) {
        D.imagens.forEach(function (r) {
          im2[r.c] = r.url;
        });
        D.certificados.forEach(function (r) {
          ce2[r.c] = r;
        });
      }
      head = PROD_COLS.map(function (x) {
        return x[1];
      })
        .concat(
          all
            ? ["Link da imagem", "Link do certificado", "Observação do certificado"].concat(
                CERT_X.map(function (k) {
                  return k[1];
                }),
              )
            : [],
        )
        .concat(
          D.campos.map(function (f, i) {
            return specHeader(i);
          }),
        );
      rows = D.produtos.map(function (p) {
        var r = PROD_COLS.map(function (x) {
            return p[x[0]] || "";
          }),
          sp = {};
        if (all) {
          var c2 = ce2[p.c] || {};
          r.push(im2[p.c] || "", c2.url || "", c2.obs || "");
          CERT_X.forEach(function (k) {
            r.push(c2[k[0]] || "");
          });
        }
        p.sp.forEach(function (x) {
          sp[x[0]] = x[1];
        });
        D.campos.forEach(function (f, i) {
          r.push(sp[i] != null ? sp[i] : "");
        });
        return r;
      });
    }
    writeXlsx(BASES[kind].file + "-ilumi-" + stamp + ".xlsx", BASES[kind].t.replace("Base de ", ""), head, rows);
  }
  function readBook(file) {
    return Promise.all([loadXLSX(), file.arrayBuffer()]).then(function (r) {
      var X = r[0],
        wb = X.read(r[1], { type: "array" }),
        sheets = {};
      wb.SheetNames.forEach(function (n) {
        sheets[n] = X.utils.sheet_to_json(wb.Sheets[n], { header: 1, raw: true, defval: null });
      });
      return sheets;
    });
  }
  function cstr(v) {
    return v == null ? "" : String(v).trim();
  }
  function findHead(aoa, need) {
    for (var r = 0; r < Math.min(aoa.length, 15); r++) {
      var row = (aoa[r] || []).map(nrm);
      if (
        row.some(function (x) {
          return /^cod/.test(x);
        }) &&
        need(row)
      )
        return r;
    }
    return -1;
  }
  function parseBase(kind, sheets) {
    var names = Object.keys(sheets);
    for (var k = 0; k < names.length; k++) {
      var aoa = sheets[names[k]],
        h,
        hdr,
        ci,
        out = [],
        seen = {},
        dup = [];
      if (kind === "imagens") {
        h = findHead(aoa, function (r) {
          return r.some(function (x) {
            return /imagem|foto/.test(x) && /link|url|imagem/.test(x);
          });
        });
        if (h < 0) continue;
        hdr = aoa[h].map(nrm);
        ci = {
          c: hdr.findIndex(function (x) {
            return /^cod/.test(x);
          }),
          u: hdr.findIndex(function (x) {
            return /imagem|foto/.test(x);
          }),
        };
        for (var i = h + 1; i < aoa.length; i++) {
          var row = aoa[i] || [],
            c = cstr(row[ci.c]);
          if (!c) continue;
          if (seen[c]) {
            dup.push(c);
            continue;
          }
          seen[c] = 1;
          out.push({ c: c, url: cstr(row[ci.u]) });
        }
        return { rows: out, dup: dup };
      }
      if (kind === "certificados") {
        h = findHead(aoa, function (r) {
          return r.some(function (x) {
            return /certific/.test(x);
          });
        });
        if (h < 0) continue;
        hdr = aoa[h].map(nrm);
        ci = {
          c: hdr.findIndex(function (x) {
            return /^cod/.test(x);
          }),
          u: hdr.findIndex(function (x) {
            return (
              /certific/.test(x) &&
              !CERT_X.some(function (k) {
                return nrm(k[1]) === x;
              })
            );
          }),
          o: hdr.findIndex(function (x) {
            return /^obs/.test(x);
          }),
        };
        var cxi = {};
        CERT_X.forEach(function (k) {
          cxi[k[0]] = hdr.indexOf(nrm(k[1]));
        });
        for (var j = h + 1; j < aoa.length; j++) {
          var rw = aoa[j] || [],
            cc = cstr(rw[ci.c]);
          if (!cc) continue;
          if (seen[cc]) {
            dup.push(cc);
            continue;
          }
          seen[cc] = 1;
          var u = cstr(rw[ci.u]),
            o = ci.o >= 0 ? cstr(rw[ci.o]) : "";
          if (u && !isUrl(u)) {
            o = o || u;
            u = "";
          }
          var cr = { c: cc, url: u, obs: o };
          CERT_X.forEach(function (k) {
            if (cxi[k[0]] >= 0) {
              var vv = cstr(rw[cxi[k[0]]]);
              if (vv) cr[k[0]] = vv;
            }
          });
          out.push(cr);
        }
        return { rows: out, dup: dup };
      }
      if (kind === "produtos" || kind === "tudo") {
        h = findHead(aoa, function (r) {
          return r.some(function (x) {
            return /^(produto|nome|descri)/.test(x);
          });
        });
        if (h < 0) continue;
        var raw = aoa[h].map(cstr);
        hdr = raw.map(nrm);
        var map = {},
          specIdx = {},
          newF = [];
        D.campos.forEach(function (f, i) {
          specIdx[nrm(specHeader(i))] = i;
        });
        var hasName = hdr.some(function (x) {
          return x === "produto" || x === "nome";
        });
        hdr.forEach(function (x, col) {
          var pc = PROD_COLS.filter(function (pc) {
            return nrm(pc[1]) === x;
          })[0];
          if (x === "nome") pc = ["n"];
          var cxk = CERT_X.filter(function (k) {
            return nrm(k[1]) === x;
          })[0];
          if (cxk) {
            map[col] = { x: "cx_" + cxk[0] };
            return;
          }
          if (x === "link da imagem") {
            map[col] = { x: "img" };
            return;
          }
          if (x === "link do certificado") {
            map[col] = { x: "ce" };
            return;
          }
          if (/^observacao/.test(x)) {
            map[col] = { x: "obs" };
            return;
          }
          if (pc && !(pc[0] === "desc" && !hasName)) {
            map[col] = { k: pc[0] };
            return;
          }
          if (!hasName && /^descri/.test(x)) {
            map[col] = { k: "n" };
            return;
          }
          if (/^cod/.test(x) && !map.code) {
            map[col] = { k: "c" };
            map.code = 1;
            return;
          }
          if (specIdx[x] != null) {
            map[col] = { s: specIdx[x] };
            return;
          }
          if (x) newF.push({ col: col, l: raw[col] });
        });
        var ccol = Object.keys(map).filter(function (c) {
          return map[c].k === "c";
        })[0];
        for (var r = h + 1; r < aoa.length; r++) {
          var ro = aoa[r] || [],
            code = cstr(ro[ccol]);
          if (!code) continue;
          if (seen[code]) {
            dup.push(code);
            continue;
          }
          seen[code] = 1;
          var rec = { c: code, sp: [], _cols: {}, _x: {} };
          Object.keys(map).forEach(function (col) {
            var m = map[col],
              v = ro[col];
            if (!m || m === 1) return;
            if (m.x) {
              rec._x[m.x] = cstr(v);
              return;
            }
            if (m.k) {
              if (m.k !== "c") {
                rec[m.k] = cstr(v);
                rec._cols[m.k] = 1;
              }
              return;
            }
            if (v == null || v === "") return;
            if (typeof v === "number") {
              if (v === 0) return;
              v = +v.toPrecision(10);
            } else v = String(v).trim();
            rec.sp.push([m.s, v]);
          });
          newF.forEach(function (nf) {
            var v = cstr(ro[nf.col]);
            if (v) rec.sp.push(["new:" + nf.l, v]);
          });
          out.push(rec);
        }
        return {
          rows: out,
          dup: dup,
          newFields: newF.map(function (f) {
            return f.l;
          }),
          cols: Object.keys(map)
            .filter(function (c) {
              return map[c] && map[c].k;
            })
            .map(function (c) {
              return map[c].k;
            }),
          xcols: Object.keys(map)
            .filter(function (c) {
              return map[c] && map[c].x;
            })
            .map(function (c) {
              return map[c].x;
            }),
        };
      }
    }
    return null;
  }
  var PEND = null;
  function openImport(kind) {
    var w = document.createElement("div");
    w.className = "sw";
    w.id = "imp";
    var b =
      kind === "completa"
        ? {
            t: "Importar planilha completa",
            d: "Formato original com as abas de produtos (CÓDIGO, DESCRIÇÃO…) e de imagens/certificados. Substitui as três bases de uma vez.",
          }
        : BASES[kind];
    w.innerHTML =
      '<div class="mod" role="dialog" aria-modal="true" aria-labelledby="impT"><button class="xbtn" data-act="impclose" aria-label="Fechar">' +
      ic("x") +
      '</button><h2 id="impT">' +
      (kind === "completa" ? b.t : "Importar " + b.t) +
      '</h2><p class="lead2">' +
      esc(b.d) +
      (kind !== "completa" ? " As outras bases não são alteradas." : "") +
      "</p>" +
      '<label class="drop" id="drop"><input type="file" id="impFile" accept=".xlsx,.xlsm,.xls" class="sr">' +
      ic("upload") +
      '<b>Escolher planilha ou arrastar até aqui</b><span>Use o arquivo baixado em “Baixar Excel”, com as colunas originais.</span></label><div id="impOut"></div></div>';
    $("#layer").appendChild(w);
    document.body.style.overflow = "hidden";
    w.addEventListener("mousedown", function (e) {
      if (e.target === w) closeImport();
    });
    var inp = $("#impFile", w),
      dr = $("#drop", w);
    inp.addEventListener("change", function () {
      if (inp.files[0]) readImport(kind, inp.files[0]);
    });
    ["dragover", "dragenter"].forEach(function (ev) {
      dr.addEventListener(ev, function (e) {
        e.preventDefault();
        dr.classList.add("on");
      });
    });
    ["dragleave", "drop"].forEach(function (ev) {
      dr.addEventListener(ev, function (e) {
        e.preventDefault();
        dr.classList.remove("on");
      });
    });
    dr.addEventListener("drop", function (e) {
      if (e.dataTransfer.files[0]) readImport(kind, e.dataTransfer.files[0]);
    });
  }
  function closeImport() {
    var w = $("#imp");
    if (w) w.remove();
    PEND = null;
    if (!$("#layer").children.length) document.body.style.overflow = "";
  }
  function readImport(kind, file) {
    var out = $("#impOut");
    out.innerHTML = "<p>Lendo " + esc(file.name) + "…</p>";
    readBook(file)
      .then(function (sheets) {
        if (kind === "completa") {
          var cat = window.BPParser.build(sheets, { fonte: file.name });
          PEND = { kind: kind, file: file.name, full: fromOriginal(cat) };
          return showImport();
        }
        var r = parseBase(kind, sheets);
        if (!r)
          throw new Error(
            kind === "tudo"
              ? "Não achei as colunas “Código” e “Produto”."
              : kind === "imagens"
                ? "Não achei as colunas “Código” e “Link da imagem”."
                : kind === "certificados"
                  ? "Não achei as colunas “Código” e “Link do certificado”."
                  : "Não achei as colunas “Código” e “Produto”.",
          );
        PEND = { kind: kind, file: file.name, r: r };
        showImport();
      })
      .catch(function (e) {
        out.innerHTML =
          '<p style="color:var(--danger)"><b>Não consegui ler esta planilha.</b> ' + esc(e.message || e) + "</p>";
      });
  }
  function fromOriginal(cat) {
    var fam = {};
    D.produtos.forEach(function (p) {
      fam[p.c] = p;
    });
    var CATN = {
      CJ: "Conjunto",
      Modulo: "Módulo",
      Extensao: "Extensão",
      EXT: "Extensão",
      Femea: "Fêmea",
      Conexao: "Conexão",
      Abracadeira: "Abraçadeira",
      Inter: "Interruptor",
      KIT: "Kit",
      Cordao: "Cordão",
      Cupula: "Cúpula",
      Rele: "Relé",
      Luminaria: "Luminária",
      Meio: "Meio cordão",
    };
    var nd = { campos: cat.fields, produtos: [], imagens: [], certificados: [] };
    cat.produtos.forEach(function (p) {
      var old = fam[p.c] || {};
      nd.produtos.push({
        c: p.c,
        n: p.n,
        linha: p.f || old.linha || "",
        familia: old.familia || "",
        categoria: old.categoria || CATN[p.t] || p.t || "",
        situacao: p.s || "",
        unidade: p.u || "",
        desc: old.desc || "",
        carac: old.carac || "",
        aplic: old.aplic || "",
        ficha: p.fi || old.ficha || "",
        sp: p.sp,
      });
      if (p.i) nd.imagens.push({ c: p.c, url: p.i });
      if (p.cs === "link") nd.certificados.push({ c: p.c, url: p.ce, obs: "" });
      else if (p.ct) nd.certificados.push({ c: p.c, url: "", obs: p.ct });
    });
    nd.rel = cat.relatorio;
    return nd;
  }
  function diffRows(oldArr, newArr, key, same) {
    var om = new Map(
        oldArr.map(function (r) {
          return [r[key], r];
        }),
      ),
      add = 0,
      chg = 0,
      seen = {};
    newArr.forEach(function (r) {
      seen[r[key]] = 1;
      var o = om.get(r[key]);
      if (!o) add++;
      else if (!same(o, r)) chg++;
    });
    var rem = oldArr.filter(function (r) {
      return !seen[r[key]];
    }).length;
    return { add: add, chg: chg, rem: rem };
  }
  function showImport() {
    var out = $("#impOut"),
      k = PEND.kind,
      h = "",
      warn = [];
    if (k === "completa") {
      var f = PEND.full,
        dp = diffRows(D.produtos, f.produtos, "c", function (a, b) {
          return (
            JSON.stringify([a.n, a.linha, a.situacao, a.unidade, a.ficha, a.sp]) ===
            JSON.stringify([b.n, b.linha, b.situacao, b.unidade, b.ficha, b.sp])
          );
        });
      h =
        '<div class="rep"><div><b>' +
        f.produtos.length +
        "</b><span>produtos</span></div><div><b>" +
        f.imagens.length +
        "</b><span>com imagem</span></div><div><b>" +
        f.certificados.filter(function (r) {
          return r.url;
        }).length +
        "</b><span>com certificado</span></div><div><b>+" +
        dp.add +
        "</b><span>novos</span></div><div><b>" +
        dp.chg +
        "</b><span>alterados</span></div><div><b>−" +
        dp.rem +
        "</b><span>removidos</span></div></div>";
      if (!f.rel.abaImagens)
        warn.push("Não encontrei a aba de imagens/certificados: os produtos ficarão sem foto e sem certificado.");
      if (f.rel.imagemSemCadastro.length)
        warn.push(
          f.rel.imagemSemCadastro.length +
            " código(s) com foto mas sem cadastro de produto: " +
            f.rel.imagemSemCadastro.slice(0, 8).join(", "),
        );
      h +=
        '<p class="note">Descrições, características, aplicações e famílias já cadastradas no site são mantidas para os códigos que continuam na planilha.</p>';
    } else {
      var rows = PEND.r.rows,
        pk = k === "produtos" || k === "tudo",
        cur = pk ? D.produtos : D[k];
      var d = diffRows(cur, rows, "c", function (a, b) {
        return pk ? false : (a.url || "") === (b.url || "") && (a.obs || "") === (b.obs || "");
      });
      if (pk) {
        d.chg = rows.filter(function (r) {
          return BY.has(r.c);
        }).length;
      }
      var orphan = rows
        .filter(function (r) {
          return !pk && !BY.has(r.c);
        })
        .map(function (r) {
          return r.c;
        });
      var inF = {};
      rows.forEach(function (r) {
        inF[r.c] = 1;
      });
      var gone = cur
        .filter(function (r) {
          return !inF[r.c];
        })
        .map(function (r) {
          return r.c;
        });
      h =
        '<div class="rep"><div><b>' +
        rows.length +
        "</b><span>linhas na planilha</span></div><div><b>+" +
        d.add +
        "</b><span>códigos novos</span></div><div><b>" +
        d.chg +
        "</b><span>" +
        (pk ? "atualizados" : "alterados") +
        "</span></div><div><b>" +
        d.rem +
        "</b><span>fora da planilha</span></div></div>";
      if (orphan.length)
        warn.push(
          orphan.length +
            " código(s) não existem na Base de Produtos e não aparecerão no site até serem cadastrados: " +
            orphan.slice(0, 8).join(", ") +
            (orphan.length > 8 ? "…" : ""),
        );
      if (PEND.r.dup.length)
        warn.push("Código repetido na planilha: " + PEND.r.dup.slice(0, 8).join(", ") + ". Usei a primeira linha.");
      if (PEND.r.newFields && PEND.r.newFields.length)
        warn.push("Colunas novas viram campos em “Outras informações”: " + PEND.r.newFields.join(", ") + ".");
      h +=
        '<div class="mode"><label><input type="radio" name="impMode" value="merge" checked><span><b>Atualizar só os códigos da planilha</b><small>Os ' +
        d.rem +
        " códigos que não estão na planilha continuam como estão.</small></span></label>" +
        '<label><input type="radio" name="impMode" value="replace"' +
        (k === "tudo" ? " checked" : "") +
        "><span><b>" +
        (pk ? "Substituir e excluir o que saiu da planilha" : "Substituir a base inteira") +
        "</b><small>" +
        (pk
          ? d.rem
            ? "Os " +
              d.rem +
              " produtos que não estão na planilha serão excluídos do catálogo, junto com seus links de imagem e certificado" +
              (gone.length ? ": " + esc(gone.slice(0, 12).join(", ")) + (gone.length > 12 ? "…" : "") : "") +
              "."
            : "Nenhum produto será excluído."
          : "Os " + d.rem + " registros fora da planilha serão apagados desta base.") +
        "</small></span></label></div>";
      if (k === "tudo") h = h.replace('value="merge" checked', 'value="merge"');
    }
    out.innerHTML =
      h +
      (warn.length
        ? '<ul class="warns">' +
          warn
            .map(function (w) {
              return "<li>" + esc(w) + "</li>";
            })
            .join("") +
          "</ul>"
        : "") +
      '<div class="mfoot" style="position:static;margin:18px 0 0;padding:0;border:0"><button class="btn btn-g" data-act="impclose">Cancelar</button><button class="btn btn-p" data-act="impapply">Aplicar e publicar</button></div>';
  }
  function applyImport() {
    if (!PEND) return;
    var k = PEND.kind,
      msg;
    if (k === "completa") {
      var f = PEND.full;
      D.campos = f.campos;
      D.produtos = f.produtos;
      D.imagens = f.imagens;
      D.certificados = f.certificados;
      D.meta.fonte = PEND.file;
      ensureLineColors();
      msg = "Planilha completa importada: " + f.produtos.length + " produtos.";
    } else {
      var mode = ($('input[name="impMode"]:checked') || {}).value || "merge",
        rows = PEND.r.rows;
      if (k === "produtos" || k === "tudo") {
        var nf = {};
        rows.forEach(function (r) {
          r.sp = r.sp.map(function (x) {
            if (typeof x[0] === "string") {
              var l = x[0].slice(4);
              if (nf[l] == null) {
                var ex = D.campos.findIndex(function (f) {
                  return f.g === "Outras informações" && f.l === l;
                });
                if (ex < 0) {
                  D.campos.push({ g: "Outras informações", l: l, u: null, k: "txt" });
                  ex = D.campos.length - 1;
                }
                nf[l] = ex;
              }
              return [nf[l], x[1]];
            }
            return x;
          });
        });
        var cur = new Map(
            D.produtos.map(function (p) {
              return [p.c, p];
            }),
          ),
          cols = PEND.r.cols;
        var merged = rows.map(function (r) {
          var o = cur.get(r.c) || {
              c: r.c,
              n: "",
              linha: "",
              familia: "",
              categoria: "",
              situacao: "",
              unidade: "",
              desc: "",
              carac: "",
              aplic: "",
              ficha: "",
              sp: [],
            },
            p = Object.assign({}, o);
          PROD_COLS.forEach(function (pc) {
            if (pc[0] !== "c" && r._cols[pc[0]]) p[pc[0]] = r[pc[0]] || "";
          });
          p.sp = r.sp;
          return p;
        });
        if (mode === "replace") D.produtos = merged;
        else {
          var mm = new Map(
            merged.map(function (p) {
              return [p.c, p];
            }),
          );
          D.produtos = D.produtos
            .map(function (p) {
              var n = mm.get(p.c);
              if (n) {
                mm.delete(p.c);
                return n;
              }
              return p;
            })
            .concat(Array.from(mm.values()));
        }
        ensureLineColors();
        if (k === "tudo") {
          var xc = PEND.r.xcols || [];
          rows.forEach(function (r) {
            if (xc.indexOf("img") >= 0) {
              D.imagens = D.imagens.filter(function (x) {
                return x.c !== r.c;
              });
              if (isUrl(r._x.img)) D.imagens.push({ c: r.c, url: r._x.img });
            }
            var hasCx = CERT_X.some(function (k) {
              return xc.indexOf("cx_" + k[0]) >= 0;
            });
            if (xc.indexOf("ce") >= 0 || xc.indexOf("obs") >= 0 || hasCx) {
              var old =
                D.certificados.filter(function (x) {
                  return x.c === r.c;
                })[0] || {};
              var u = xc.indexOf("ce") >= 0 ? r._x.ce : old.url || "",
                o = xc.indexOf("obs") >= 0 ? r._x.obs : old.obs || "";
              if (u && !isUrl(u)) {
                o = o || u;
                u = "";
              }
              var nr = { c: r.c, url: u, obs: o };
              CERT_X.forEach(function (k) {
                var vv = xc.indexOf("cx_" + k[0]) >= 0 ? r._x["cx_" + k[0]] : old[k[0]] || "";
                if (vv) nr[k[0]] = vv;
              });
              D.certificados = D.certificados.filter(function (x) {
                return x.c !== r.c;
              });
              if (u || o || nr.num) D.certificados.push(nr);
            }
          });
        }
        if (mode === "replace") {
          var keep = {};
          D.produtos.forEach(function (p) {
            keep[p.c] = 1;
          });
          D.imagens = D.imagens.filter(function (x) {
            return keep[x.c];
          });
          D.certificados = D.certificados.filter(function (x) {
            return keep[x.c];
          });
          SEL.list = SEL.list.filter(function (c) {
            return keep[c];
          });
          saveSel();
        }
      } else {
        var clean = rows
          .filter(function (r) {
            return k === "imagens" ? isUrl(r.url) : isUrl(r.url) || r.obs || r.num;
          })
          .map(function (r) {
            if (k === "imagens") return { c: r.c, url: r.url };
            var o = { c: r.c, url: isUrl(r.url) ? r.url : "", obs: r.obs || "" };
            CERT_X.forEach(function (x) {
              if (r[x[0]]) o[x[0]] = r[x[0]];
            });
            return o;
          });
        if (mode === "replace") D[k] = clean;
        else {
          var inFile = {};
          rows.forEach(function (r) {
            inFile[r.c] = 1;
          });
          D[k] = D[k]
            .filter(function (r) {
              return !inFile[r.c];
            })
            .concat(clean);
        }
      }
      msg = BASES[k].t + " atualizada (" + rows.length + " linhas).";
    }
    publish(msg, "#/admin");
  }
  function ensureLineColors() {
    var pal = [
      "#2F6BD6",
      "#E0601F",
      "#0E9AA0",
      "#6E4BC8",
      "#C98F00",
      "#D6457A",
      "#149546",
      "#5B6B7C",
      "#8A5A2B",
      "#1F8FD1",
    ];
    var i = Object.keys(D.linhas).length;
    D.produtos.forEach(function (p) {
      if (p.linha && !D.linhas[p.linha]) {
        D.linhas[p.linha] = pal[i % pal.length];
        i++;
      }
    });
  }
  function renderAdmin() {
    if (!ADMIN) {
      renderLogin();
      return;
    }
    var tabs = [
      ["bases", "Bases de dados"],
      ["pendencias", "Pendências (" + pendCount() + ")"],
      ["treinos", "Treinamentos"],
      ["marketing", "Catálogo PDF"],
      ["mktprod", "Produtos de Marketing"],
      ["produtos", "Produtos"],
      ["aparencia", "Aparência"],
      ["linhas", "Linhas"],
      ["usuarios", "Logins"],
    ];
    var h =
      '<div class="adm-h"><div><p class="eyebrow">Painel administrativo · conectado como ' +
      esc(sessionUser()) +
      '</p><h1>Gerenciar catálogo</h1><p class="sub" style="margin-bottom:0">Alterações são publicadas para todos que acessam o site.</p></div><div class="frow"><button class="btn btn-g btn-sm" data-act="logout">Sair</button><button class="btn btn-g btn-sm" data-act="sitehtml">' +
      ic("dl") +
      'Baixar index.html para o site</button><button class="btn btn-p" data-act="new">' +
      ic("plus") +
      "Novo produto</button></div></div>" +
      '<p class="banner" id="wNote" hidden>Sua conta no claude.ai está com acesso só de leitura a este link. Você pode navegar pelo painel, mas para salvar alterações peça ao responsável que compartilhe o link com permissão de edição.</p>' +
      '<div class="tabs" role="tablist">' +
      tabs
        .map(function (t) {
          return (
            '<button role="tab" data-act="tab" data-v="' +
            t[0] +
            '" aria-selected="' +
            (S.tab === t[0]) +
            '">' +
            t[1] +
            "</button>"
          );
        })
        .join("") +
      '</div><div id="admBody"></div>' +
      footer();
    $("#app").innerHTML = h;
    drawAdminTab();
    writerNote();
  }
  function drawAdminTab() {
    var b = $("#admBody");
    if (!b) return;
    if (S.tab === "produtos") {
      b.innerHTML =
        '<div class="frow" style="margin-bottom:14px"><div class="field" style="flex:1;max-width:420px"><label for="aq">Buscar produto</label><input id="aq" type="search" placeholder="Código ou nome" value="' +
        esc(S.aq || "") +
        '"></div></div><div class="tblw"><table class="ptable"><thead><tr><th>Código</th><th>Produto</th><th class="hide-s">Linha</th><th class="hide-s">Foto</th><th class="hide-s">Certificado</th><th></th></tr></thead><tbody id="aRows"></tbody></table></div><p class="note" id="aMore"></p>';
      var draw = function () {
        var r = runSearch({ q: S.aq || "", raw: false, sort: "cod" }),
          sl = r.slice(0, 150);
        $("#aRows").innerHTML = sl
          .map(function (p) {
            return (
              '<tr><td class="c">' +
              esc(p.c) +
              "</td><td>" +
              esc(p.n) +
              '</td><td class="hide-s">' +
              lineTag(p) +
              '</td><td class="hide-s">' +
              (p.i ? "Sim" : "-") +
              '</td><td class="hide-s">' +
              (p.cs === "link" ? "Sim" : p.ct ? esc(p.ct) : "-") +
              '</td><td class="a"><button class="ibtn" data-act="edit" data-c="' +
              esc(p.c) +
              '" aria-label="Editar ' +
              esc(p.c) +
              '">' +
              ic("edit") +
              '</button> <button class="ibtn" data-act="del" data-c="' +
              esc(p.c) +
              '" aria-label="Excluir ' +
              esc(p.c) +
              '">' +
              ic("trash") +
              "</button></td></tr>"
            );
          })
          .join("");
        $("#aMore").textContent =
          r.length > 150
            ? "Mostrando 150 de " + r.length + ". Refine a busca para ver outros."
            : r.length + " produto(s).";
      };
      var keep = { q: S.q, linha: S.linha, fam: S.fam, cat: S.cat, un: S.un, foto: S.foto, cert: S.cert, inat: true };
      Object.assign(S, { q: "", linha: [], fam: [], cat: [], un: [], foto: false, cert: false, inat: true });
      draw();
      Object.assign(S, keep);
      $("#aq").addEventListener("input", function () {
        S.aq = this.value;
        var k2 = { q: S.q, linha: S.linha, fam: S.fam, cat: S.cat, un: S.un, foto: S.foto, cert: S.cert, inat: S.inat };
        Object.assign(S, { q: "", linha: [], fam: [], cat: [], un: [], foto: false, cert: false, inat: true });
        draw();
        Object.assign(S, k2);
      });
    } else if (S.tab === "aparencia") {
      HD = Object.assign({ c1: "#0B3B22", c2: "#0F4A2B", esc: 0.45, marca: true, img: "" }, heroCfg());
      TM = Object.assign({}, TEMA_DEF, D.tema || {});
      if (D.site && D.site.bg && !(D.tema && D.tema.bg)) TM.bg = D.site.bg;
      b.innerHTML =
        temaHtml() +
        '<div class="appear"><div class="hero hero-prev" id="hPrev"></div><form class="panel" id="hf" novalidate><h2>Fundo da faixa principal</h2>' +
        '<div class="crow"><input type="color" id="hC1" value="' +
        esc(HD.c1) +
        '"><b>Cor principal</b><code>' +
        esc(HD.c1) +
        "</code></div>" +
        '<div class="crow"><input type="color" id="hC2" value="' +
        esc(HD.c2) +
        '"><b>Cor do brilho</b><code>' +
        esc(HD.c2) +
        "</code></div>" +
        '<div class="field"><label>Imagem de fundo (opcional)</label><label class="drop" style="margin:0;padding:18px"><input type="file" id="hImg" accept="image/*" class="sr">' +
        ic("upload") +
        '<b>Escolher imagem</b><span>JPG ou PNG. A imagem é reduzida automaticamente.</span></label><button type="button" class="link" id="hRm" style="align-self:flex-start"' +
        (HD.img ? "" : " hidden") +
        ">Remover imagem</button></div>" +
        '<div class="field"><label for="hEsc">Escurecer a imagem <span id="hEscV">' +
        Math.round(HD.esc * 100) +
        '%</span></label><input type="range" id="hEsc" min="0" max="85" step="5" value="' +
        Math.round(HD.esc * 100) +
        '"><small>Deixe o texto branco sempre legível.</small></div>' +
        '<label class="mrow"><input type="checkbox" id="hMarca"' +
        (HD.marca !== false ? " checked" : "") +
        "> Mostrar marca d’água “ILUMI”</label>" +
        '<div class="acts"><button class="btn btn-p" type="submit">Publicar aparência</button><button class="btn btn-g" type="button" id="hReset">Restaurar padrão</button></div></form></div>';
      drawHeroPrev();
      bindHeroForm();
      bindTema();
    } else if (S.tab === "usuarios") {
      var me = sessionUser();
      b.innerHTML =
        '<div class="selv" style="padding-top:0"><div><h2 style="font-size:22px;margin-bottom:12px">Logins com acesso ao painel</h2><div class="rows">' +
        (D.usuarios || [])
          .map(function (x) {
            return (
              '<div class="row" style="grid-template-columns:minmax(0,1fr) auto"><div class="info"><div class="code">' +
              esc(x.u) +
              '</div><p class="nm" style="min-height:0">' +
              (x.u === me ? "Você está conectado com este login" : "Acesso ao painel administrativo") +
              "</p></div>" +
              ((D.usuarios || []).length > 1
                ? '<button class="ibtn" data-act="deluser" data-v="' +
                  esc(x.u) +
                  '" aria-label="Remover login ' +
                  esc(x.u) +
                  '">' +
                  ic("trash") +
                  "</button>"
                : "") +
              "</div>"
            );
          })
          .join("") +
        "</div>" +
        '<p class="note" style="margin-top:14px">As senhas ficam guardadas de forma cifrada. Para trocar a senha de um login, cadastre-o de novo com a mesma identificação.</p></div>' +
        '<form class="panel" id="uf" novalidate><h2>Novo login ou nova senha</h2><div class="field"><label for="nuU">Login</label><input id="nuU" autocomplete="off" autocapitalize="characters" spellcheck="false"><span class="msg" hidden></span></div><div class="field"><label for="nuP">Senha</label><input id="nuP" type="password" autocomplete="new-password"><small>Mínimo de 6 caracteres.</small><span class="msg" hidden></span></div><div class="field"><label for="nuC">Repita a senha</label><input id="nuC" type="password" autocomplete="new-password"><span class="msg" hidden></span></div><button class="btn btn-p" type="submit">Salvar login e publicar</button></form></div>';
      $("#uf").addEventListener("submit", function (e) {
        e.preventDefault();
        saveUser();
      });
    } else if (S.tab === "pendencias") {
      drawPend(b);
    } else if (S.tab === "treinos" || S.tab === "marketing") {
      drawMatAdmin(b, S.tab);
    } else if (S.tab === "mktprod") {
      drawMpAdmin(b);
    } else if (S.tab === "linhas") {
      LV = {};
      LINHAS.forEach(function (l) {
        LV[l.n] = { cor: lineColor(l.n) || "#5B6B7C", img: lineImg(l.n), d3: (D.linha3d || {})[l.n] || "" };
      });
      drawLinesAdmin();
    } else {
      var cov = {
        imagens: D.imagens.filter(function (r) {
          return BY.has(r.c);
        }).length,
        certificados: D.certificados.filter(function (r) {
          return BY.has(r.c) && isUrl(r.url);
        }).length,
      };
      b.innerHTML =
        '<div class="base geral"><div><h3>Planilha geral de produtos</h3><p class="note" style="margin:6px 0 0">Todos os ' +
        D.produtos.length +
        " produtos em uma planilha só, com dados, especificações e os links de imagem, certificado e ficha. Para excluir muitos produtos de uma vez: baixe, apague as linhas que não quer mais e importe escolhendo “Substituir e excluir o que saiu da planilha”.</p></div>" +
        '<div class="bb"><button class="btn btn-g btn-sm" data-act="exp" data-v="tudo">' +
        ic("dl") +
        'Baixar planilha geral</button><button class="btn btn-p btn-sm" data-act="imp" data-v="tudo">' +
        ic("upload") +
        "Importar planilha geral</button></div></div>" +
        '<h3 class="tlabel" style="margin:28px 0 12px">Bases separadas</h3><div class="bases">' +
        ["imagens", "certificados", "produtos"]
          .map(function (k) {
            var x = BASES[k];
            var big = k === "produtos" ? D.produtos.length : k === "imagens" ? cov.imagens : cov.certificados;
            var info =
              k === "produtos"
                ? [
                    "<li>" + LINHAS.length + " linhas, " + FAMS.length + " famílias</li>",
                    "<li>" + D.campos.length + " campos de especificação</li>",
                  ]
                : [
                    "<li>de " + D.produtos.length + " produtos cadastrados</li>",
                    k === "certificados"
                      ? "<li>" +
                        D.certificados.filter(function (r) {
                          return !isUrl(r.url) && r.obs;
                        }).length +
                        " com observação (sem link)</li>"
                      : "",
                  ];
            return (
              '<div class="base"><div><h3>' +
              x.t +
              '</h3><p class="note" style="margin:6px 0 0">' +
              esc(x.d) +
              '</p></div><div><span class="big">' +
              big +
              '</span> <span class="note">' +
              (k === "produtos" ? "produtos" : "com link") +
              "</span></div><ul>" +
              info.join("") +
              "</ul>" +
              '<div class="bb"><button class="btn btn-g btn-sm" data-act="exp" data-v="' +
              k +
              '">' +
              ic("dl") +
              'Baixar Excel</button><button class="btn btn-p btn-sm" data-act="imp" data-v="' +
              k +
              '">' +
              ic("upload") +
              "Importar</button></div></div>"
            );
          })
          .join("") +
        "</div>" +
        '<div class="sec" style="margin-top:36px"><div class="base"><h3>Planilha completa (formato antigo)</h3><p class="note" style="margin:0">Para recarregar tudo a partir da planilha original LINK_PARA_FOTOS_E_CERTIFICADOS, com as abas de produtos e de imagens/certificados.</p><div class="bb"><button class="btn btn-g btn-sm" data-act="imp" data-v="completa">' +
        ic("upload") +
        "Importar planilha completa</button></div></div></div>";
    }
  }

  /* ===================== formulário de produto ===================== */
  var OBS_OPTS = ["Certificação não obrigatória", "Não encontrado"];
  function dl(id, arr) {
    return (
      '<datalist id="' +
      id +
      '">' +
      arr
        .map(function (x) {
          return '<option value="' + esc(x.n || x) + '">';
        })
        .join("") +
      "</datalist>"
    );
  }
  function fld(id, label, val, o) {
    o = o || {};
    return (
      '<div class="field' +
      (o.full ? " full" : "") +
      '"><label for="' +
      id +
      '">' +
      label +
      (o.req ? " *" : "") +
      "</label>" +
      (o.area
        ? '<textarea id="' + id + '">' + esc(val) + "</textarea>"
        : '<input id="' +
          id +
          '" value="' +
          esc(val) +
          '"' +
          (o.list ? ' list="' + o.list + '"' : "") +
          (o.ph ? ' placeholder="' + esc(o.ph) + '"' : "") +
          (o.type ? ' type="' + o.type + '"' : "") +
          ">") +
      (o.hint ? "<small>" + esc(o.hint) + "</small>" : "") +
      '<span class="msg" hidden></span></div>'
    );
  }
  function normImg(u) {
    u = String(u || "").trim();
    var id = /drive\.google\.com/.test(u) && driveId(u);
    return id ? "https://drive.google.com/uc?export=view&id=" + id : u;
  }
  function imRow(u) {
    return (
      '<div class="imrow"><span class="imgprev">' +
      (isUrl(u) ? '<img src="' + esc(u) + '" alt="" referrerpolicy="no-referrer">' : "") +
      '</span><input value="' +
      esc(u) +
      '" placeholder="https://drive.google.com/…" aria-label="Link da imagem adicional"><button type="button" class="ibtn" data-act="imup" aria-label="Subir">↑</button><button type="button" class="ibtn" data-act="imdown" aria-label="Descer">↓</button><button type="button" class="ibtn" data-act="imdel" aria-label="Remover imagem">' +
      ic("trash") +
      "</button></div>"
    );
  }
  document.addEventListener("input", function (e) {
    var i = e.target;
    if (i.closest && i.closest(".imrow") && i.tagName === "INPUT") {
      var u = i.value.trim(),
        pv = i.parentNode.querySelector(".imgprev");
      pv.innerHTML = isUrl(u) ? '<img src="' + esc(normImg(u)) + '" alt="" referrerpolicy="no-referrer">' : "";
      var mf = $("#imgMaisF");
      if (mf) {
        mf.classList.remove("err");
        $(".msg", mf).hidden = true;
      }
    }
  });
  function openForm(code) {
    var p = code ? BY.get(code) : null,
      isNew = !p;
    p = p || {
      c: "",
      n: "",
      linha: "",
      familia: "",
      categoria: "",
      situacao: "Ativo",
      unidade: "PC",
      desc: "",
      carac: "",
      aplic: "",
      ficha: "",
      sp: [],
      i: "",
      ce: "",
      ct: "",
    };
    var cr =
      D.certificados.filter(function (r) {
        return r.c === p.c;
      })[0] || {};
    var spv = {};
    p.sp.forEach(function (x) {
      spv[x[0]] = x[1];
    });
    var groups = [],
      gi = {};
    D.campos.forEach(function (f, i) {
      var g = f.g || "Informações";
      if (gi[g] == null) {
        gi[g] = groups.length;
        groups.push({ g: g, f: [] });
      }
      groups[gi[g]].f.push(i);
    });
    var w = document.createElement("div");
    w.className = "sw";
    w.id = "pform";
    w.innerHTML =
      '<form class="mod wide" role="dialog" aria-modal="true" aria-labelledby="pfT" novalidate><button type="button" class="xbtn" data-act="formclose" aria-label="Fechar">' +
      ic("x") +
      "</button>" +
      '<h2 id="pfT">' +
      (isNew ? "Novo produto" : "Editar produto " + esc(p.c)) +
      '</h2><p class="lead2">' +
      (isNew
        ? "Preencha os dados. Ao salvar, o produto aparece no catálogo para todos."
        : "As alterações aparecem no catálogo para todos depois de salvar.") +
      "</p>" +
      dl("dlL", LINHAS) +
      dl("dlF", FAMS) +
      dl("dlC", CATS) +
      dl("dlU", UNS) +
      dl("dlS", ["Ativo", "Descontinuado"]) +
      dl("dlO", OBS_OPTS) +
      '<div class="fgrid">' +
      fld("f_c", "Código", p.c, { req: 1 }) +
      fld("f_n", "Nome do produto", p.n, { req: 1, full: 1 }) +
      fld("f_linha", "Linha", p.linha, { list: "dlL", ph: "Ex.: Vivaz" }) +
      fld("f_familia", "Família", p.familia, { list: "dlF" }) +
      fld("f_categoria", "Categoria", p.categoria, { list: "dlC" }) +
      fld("f_situacao", "Situação", p.situacao, { list: "dlS" }) +
      fld("f_unidade", "Unidade", p.unidade, { list: "dlU", hint: "PC, PT, PO, CX…" }) +
      fld("f_ncm", "NCM", p.ncm, { ph: "0000.00.00", hint: "Classificação fiscal (8 dígitos)" }) +
      "</div>" +
      '<div class="fsec"><h3>Descrição e uso</h3><div class="fgrid">' +
      fld("f_desc", "Descrição", p.desc, { area: 1, full: 1 }) +
      fld("f_carac", "Características", p.carac, { area: 1, full: 1 }) +
      fld("f_aplic", "Aplicações", p.aplic, { area: 1, full: 1 }) +
      "</div></div>" +
      '<div class="fsec"><h3>Materiais (links do Google Drive)</h3><div class="fgrid"><div class="field full"><label for="f_img">Link da imagem</label><div style="display:flex;gap:12px;align-items:center"><span class="imgprev" id="imgPrev">' +
      (p.i ? '<img src="' + esc(p.i) + '" alt="" referrerpolicy="no-referrer">' : "") +
      '</span><input id="f_img" value="' +
      esc(p.i || "") +
      '" placeholder="https://drive.google.com/…" style="flex:1"></div><small>Foto principal: aparece no card, na página do produto e na ficha.</small><span class="msg" hidden></span></div>' +
      '<div class="field full" id="imgMaisF"><label>Imagens adicionais</label><div class="imrows" id="imRows">' +
      ((D.imgMais || {})[p.c] || []).map(imRow).join("") +
      '</div><button type="button" class="btn btn-g btn-sm" data-act="imadd">' +
      ic("plus") +
      'Adicionar imagem</button><small>Sem limite de quantidade. Aparecem como miniaturas na página do produto e como QR Code na ficha. Use as setas para mudar a ordem.</small><span class="msg" hidden></span></div>' +
      fld("f_ce", "Link do certificado", cr.url || "", { ph: "https://drive.google.com/…" }) +
      fld("f_obs", "Observação do certificado", cr.obs || "", { list: "dlO", hint: "Use quando não houver link." }) +
      fld("f_cnum", "Nº do certificado", cr.num || "", { ph: "Ex.: TÜV 26.1268" }) +
      fld("f_cval", "Validade do certificado", cr.val || "", { ph: "dd/mm/aaaa" }) +
      fld("f_cnorma", "Norma / Portaria", cr.norma || "", { full: 1 }) +
      fld("f_cdc", "Descrição no certificado", cr.dc || "", { area: 1, full: 1 }) +
      fld("f_ficha", "Link da ficha técnica", p.ficha, { ph: "https://…" }) +
      "</div></div>" +
      '<div class="fsec"><h3>Especificações técnicas</h3>' +
      groups
        .map(function (g, gi2) {
          return (
            '<details class="spg"' +
            (gi2 === 0 ? " open" : "") +
            "><summary>" +
            esc(g.g) +
            '</summary><div class="fgrid">' +
            g.f
              .map(function (i) {
                var f = D.campos[i];
                return fld(
                  "sp_" + i,
                  esc(f.l) + (f.u ? " " + esc(f.u) : ""),
                  spv[i] != null ? (typeof spv[i] === "number" ? String(spv[i]).replace(".", ",") : spv[i]) : "",
                  {},
                );
              })
              .join("") +
            "</div></details>"
          );
        })
        .join("") +
      "</div>" +
      '<div class="mfoot">' +
      (isNew
        ? ""
        : '<button type="button" class="btn btn-x" data-act="formdel" data-c="' +
          esc(p.c) +
          '" style="margin-right:auto">' +
          ic("trash") +
          "Excluir produto</button>") +
      '<button type="button" class="btn btn-g" data-act="formclose">Cancelar</button><button type="submit" class="btn btn-p">' +
      (isNew ? "Cadastrar e publicar" : "Salvar e publicar") +
      "</button></div></form>";
    $("#layer").appendChild(w);
    document.body.style.overflow = "hidden";
    var form = $("form", w);
    form._orig = isNew ? null : p.c;
    $("#f_img", w).addEventListener("input", function () {
      var u = this.value.trim();
      $("#imgPrev").innerHTML = isUrl(u) ? '<img src="' + esc(u) + '" alt="" referrerpolicy="no-referrer">' : "";
    });
    form.addEventListener("submit", function (e) {
      e.preventDefault();
      saveForm(form);
    });
    $("#f_c", w).focus();
  }
  var HD = null;
  function drawHeroPrev() {
    var p = $("#hPrev");
    if (!p) return;
    p.setAttribute("style", heroStyle(HD));
    p.innerHTML =
      (HD.marca !== false ? '<span class="wm" aria-hidden="true" translate="no">ILUMI</span>' : "") +
      '<div><img class="logo-w" src="' +
      LOGO +
      '" alt=""><h1>Foto, certificado e ficha de cada produto.</h1><p class="lead">Busque pelo código, nome ou linha e monte a seleção.</p></div>';
  }
  function shrinkImg(file, cap, widths) {
    cap = cap || 200000;
    widths = widths || [1600, 1300, 1100];
    return new Promise(function (res, rej) {
      var r = new FileReader();
      r.onerror = rej;
      r.onload = function () {
        var im = new Image();
        im.onerror = function () {
          rej(new Error("img"));
        };
        im.onload = function () {
          function enc(w, q) {
            var sc = Math.min(1, w / im.width),
              cv = document.createElement("canvas");
            cv.width = Math.round(im.width * sc);
            cv.height = Math.round(im.height * sc);
            cv.getContext("2d").drawImage(im, 0, 0, cv.width, cv.height);
            return cv.toDataURL("image/jpeg", q);
          }
          var d = enc(widths[0], 0.8);
          if (d.length > cap) d = enc(widths[1], 0.7);
          if (d.length > cap) d = enc(widths[2], 0.6);
          if (d.length > cap) d = enc(Math.round(widths[2] * 0.75), 0.55);
          res(d);
        };
        im.src = r.result;
      };
      r.readAsDataURL(file);
    });
  }
  function bindHeroForm() {
    function col(id, k) {
      var i = $("#" + id);
      i.addEventListener("input", function () {
        HD[k] = i.value.toUpperCase();
        i.parentNode.querySelector("code").textContent = HD[k];
        drawHeroPrev();
      });
    }
    col("hC1", "c1");
    col("hC2", "c2");
    $("#hEsc").addEventListener("input", function () {
      HD.esc = +this.value / 100;
      $("#hEscV").textContent = this.value + "%";
      drawHeroPrev();
    });
    $("#hMarca").addEventListener("change", function () {
      HD.marca = this.checked;
      drawHeroPrev();
    });
    $("#hImg").addEventListener("change", function () {
      var f = this.files[0];
      if (!f) return;
      shrinkImg(f)
        .then(function (d) {
          HD.img = d;
          $("#hRm").hidden = false;
          drawHeroPrev();
        })
        .catch(function () {
          toast("Não consegui abrir essa imagem. Tente um JPG ou PNG.");
        });
    });
    $("#hRm").addEventListener("click", function () {
      HD.img = "";
      this.hidden = true;
      drawHeroPrev();
    });
    $("#hReset").addEventListener("click", function () {
      HD = { c1: "#0B3B22", c2: "#0F4A2B", esc: 0.45, marca: true, img: "" };
      drawAdminTabKeep();
    });
    $("#hf").addEventListener("submit", function (e) {
      e.preventDefault();
      saveAppear();
    });
  }
  /* ---- tema: cores e fontes do site ---- */
  var TEMA_DEF = {
    bg: "#2D3D31",
    texto: "",
    card: "#FFFFFF",
    cardTexto: "#111915",
    destaque: "#149546",
    fTit: "Montserrat",
    fTxt: "Montserrat",
    peso: 900,
    tam: 15,
    raio: 18,
  };
  var FONTES = {
    "SF Pro (Apple)": "400;500;600;700",
    Montserrat: "400;500;600;700;800;900",
    Poppins: "400;500;600;700;800;900",
    Raleway: "400;500;600;700;800;900",
    "Nunito Sans": "400;600;700;800;900",
    "Work Sans": "400;500;600;700;800;900",
    "Space Grotesk": "500;600;700",
    Inter: "400;500;600;700",
    "DM Sans": "400;500;600;700;800;900",
    Archivo: "400;500;600;700;800;900",
    Outfit: "400;500;600;700;800;900",
    Lato: "400;700;900",
    "Open Sans": "400;500;600;700;800",
    Roboto: "400;500;700;900",
    "Playfair Display": "400;500;600;700;800;900",
  };
  var TM = null,
    FLOADED = { Montserrat: 1 };
  function hx(h) {
    var m = /^#?([0-9a-f]{6})$/i.exec(h || "");
    var n = m ? parseInt(m[1], 16) : 0;
    return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
  }
  function mixc(a, b, t) {
    var x = hx(a),
      y = hx(b);
    return (
      "#" +
      x
        .map(function (v, i) {
          return ("0" + Math.round(v * (1 - t) + y[i] * t).toString(16)).slice(-2);
        })
        .join("")
        .toUpperCase()
    );
  }
  function fontStack(f) {
    if (f === APPLE_F)
      return "-apple-system,BlinkMacSystemFont,'SF Pro Display','SF Pro Text','Inter','Helvetica Neue',Arial,sans-serif";
    return (
      (f === "Montserrat" ? "'Gotham','Montserrat'" : "'" + f + "','Montserrat'") +
      ",system-ui,-apple-system,'Segoe UI',sans-serif"
    );
  }
  var APPLE_F = "SF Pro (Apple)";
  function loadFont(f) {
    if (!f || FLOADED[f] || !FONTES[f]) return;
    FLOADED[f] = 1;
    var gf = f === APPLE_F ? "Inter" : f;
    var l = document.createElement("link");
    l.rel = "stylesheet";
    l.href =
      "https://fonts.googleapis.com/css2?family=" + gf.replace(/ /g, "+") + ":wght@" + FONTES[f] + "&display=swap";
    document.head.appendChild(l);
  }
  function applyTheme(t) {
    t = Object.assign({}, TEMA_DEF, D && D.site && D.site.bg ? { bg: D.site.bg } : {}, (D && D.tema) || {}, t || {});
    var r = document.documentElement,
      st = r.style,
      dark = lum(t.bg) <= 0.36,
      ink = t.texto || (dark ? "#EEF3EF" : "#111915");
    var set = function (k, v) {
      st.setProperty(k, v);
    };
    set("--bg", t.bg);
    set("--ink", ink);
    set("--mut", mixc(ink, t.bg, 0.3));
    set("--line", mixc(ink, t.bg, 0.84));
    set("--line2", mixc(ink, t.bg, 0.7));
    set("--brand", t.destaque);
    set("--brand-ink", dark ? mixc(t.destaque, "#FFFFFF", 0.5) : mixc(t.destaque, "#000000", 0.22));
    set("--tint", mixc(t.destaque, t.bg, 0.8));
    set("--focus", dark ? mixc(t.destaque, "#FFFFFF", 0.5) : t.destaque);
    set("--surface", t.card);
    set("--surface-2", mixc(t.card, t.cardTexto, 0.04));
    set("--s-ink", t.cardTexto);
    set("--s-mut", mixc(t.cardTexto, t.card, 0.38));
    set("--s-line", mixc(t.cardTexto, t.card, 0.88));
    set("--s-line2", mixc(t.cardTexto, t.card, 0.78));
    set("--s-brand-ink", lum(t.card) > 0.36 ? mixc(t.destaque, "#000000", 0.22) : mixc(t.destaque, "#FFFFFF", 0.5));
    set("--s-tint", mixc(t.destaque, t.card, 0.86));
    set("--f-head", fontStack(t.fTit));
    set("--f-body", fontStack(t.fTxt));
    set("--w-black", String(t.peso));
    set("--fs", t.tam + "px");
    set("--r-card", t.raio + "px");
    set("--r-lg", +t.raio + 10 + "px");
    r.classList.toggle("bg-light", !dark);
    loadFont(t.fTit);
    loadFont(t.fTxt);
  }
  function applySite() {
    applyTheme();
  }
  function temaHtml() {
    function cc(id, label, val, extra) {
      return (
        '<label class="tc"><input type="color" id="' +
        id +
        '" value="' +
        esc(val) +
        '"><span><b>' +
        label +
        '</b><code id="' +
        id +
        'V">' +
        esc(val) +
        "</code>" +
        (extra || "") +
        "</span></label>"
      );
    }
    function fsel(id, val) {
      return (
        '<select id="' +
        id +
        '">' +
        Object.keys(FONTES)
          .map(function (f) {
            return (
              '<option value="' +
              esc(f) +
              '"' +
              (f === val ? " selected" : "") +
              ">" +
              esc(f === "Montserrat" ? "Montserrat (parecida com Gotham)" : f) +
              "</option>"
            );
          })
          .join("") +
        "</select>"
      );
    }
    var autoInk = lum(TM.bg) <= 0.36 ? "#EEF3EF" : "#111915";
    return (
      '<div class="secbox tema"><div class="th"><div><h3>Cores e fontes do site</h3><p class="note" style="margin:4px 0 0">As mudanças aparecem na hora em toda a página. Publique para valer para todos.</p></div><div class="frow"><button type="button" class="btn btn-g btn-sm" id="tReset">Restaurar padrão</button><button type="button" class="btn btn-p btn-sm" data-act="saveappear">Publicar aparência</button></div></div>' +
      '<p class="tlabel">Cores</p><div class="tgrid">' +
      cc("tBg", "Fundo do site", TM.bg) +
      cc(
        "tTx",
        "Texto sobre o fundo",
        TM.texto || autoInk,
        '<span class="auto"><input type="checkbox" id="tTxA"' + (TM.texto ? "" : " checked") + "> automático</span>",
      ) +
      cc("tCard", "Cards e painéis", TM.card) +
      cc("tCardTx", "Texto dos cards", TM.cardTexto) +
      cc("tDest", "Destaque (botões e links)", TM.destaque) +
      "</div>" +
      '<p class="tlabel">Fontes e formas</p><div class="tgrid">' +
      '<div class="field"><label for="tFT">Fonte dos títulos</label>' +
      fsel("tFT", TM.fTit) +
      "</div>" +
      '<div class="field"><label for="tPeso">Peso dos títulos</label><select id="tPeso">' +
      [
        [900, "Black (mais grosso)"],
        [800, "Extra bold"],
        [700, "Bold"],
        [600, "Semibold"],
      ]
        .map(function (o) {
          return '<option value="' + o[0] + '"' + (+TM.peso === o[0] ? " selected" : "") + ">" + o[1] + "</option>";
        })
        .join("") +
      "</select></div>" +
      '<div class="field"><label for="tFX">Fonte dos textos</label>' +
      fsel("tFX", TM.fTxt) +
      "</div>" +
      '<div class="field"><label for="tTam">Tamanho do texto <span id="tTamV">' +
      TM.tam +
      'px</span></label><input type="range" id="tTam" min="13" max="18" step="1" value="' +
      TM.tam +
      '"></div>' +
      '<div class="field"><label for="tRaio">Arredondamento dos cards <span id="tRaioV">' +
      TM.raio +
      'px</span></label><input type="range" id="tRaio" min="0" max="30" step="2" value="' +
      TM.raio +
      '"></div></div></div>'
    );
  }
  function bindTema() {
    function auto() {
      return lum(TM.bg) <= 0.36 ? "#EEF3EF" : "#111915";
    }
    function col(id, k) {
      var i = $("#" + id);
      if (!i) return;
      i.addEventListener("input", function () {
        TM[k] = i.value.toUpperCase();
        $("#" + id + "V").textContent = TM[k];
        if (id === "tTx") {
          $("#tTxA").checked = false;
        }
        if (id === "tBg" && !TM.texto) {
          $("#tTx").value = auto();
          $("#tTxV").textContent = auto();
        }
        applyTheme(TM);
      });
    }
    col("tBg", "bg");
    col("tTx", "texto");
    col("tCard", "card");
    col("tCardTx", "cardTexto");
    col("tDest", "destaque");
    $("#tTxA").addEventListener("change", function () {
      if (this.checked) {
        TM.texto = "";
        $("#tTx").value = auto();
        $("#tTxV").textContent = auto();
      } else TM.texto = $("#tTx").value.toUpperCase();
      applyTheme(TM);
    });
    $("#tFT").addEventListener("change", function () {
      TM.fTit = this.value;
      applyTheme(TM);
    });
    $("#tFX").addEventListener("change", function () {
      TM.fTxt = this.value;
      applyTheme(TM);
    });
    $("#tPeso").addEventListener("change", function () {
      TM.peso = +this.value;
      applyTheme(TM);
    });
    $("#tTam").addEventListener("input", function () {
      TM.tam = +this.value;
      $("#tTamV").textContent = this.value + "px";
      applyTheme(TM);
    });
    $("#tRaio").addEventListener("input", function () {
      TM.raio = +this.value;
      $("#tRaioV").textContent = this.value + "px";
      applyTheme(TM);
    });
    $("#tReset").addEventListener("click", function () {
      TM = Object.assign({}, TEMA_DEF);
      applyTheme(TM);
      var box = $("#admBody .tema");
      box.outerHTML = temaHtml();
      bindTema();
      toast("Padrão restaurado na prévia. Publique para valer para todos.");
    });
  }
  function saveAppear() {
    D.tema = Object.assign({}, TM);
    if (D.site) delete D.site.bg;
    D.hero = { c1: HD.c1, c2: HD.c2, esc: HD.esc, marca: HD.marca, img: HD.img || "" };
    publish("Aparência publicada.", "#/admin?tab=aparencia");
  }
  /* fundos das linhas */
  var LV = null;
  function lineImg(l) {
    return (D.linhaImg && D.linhaImg[l]) || "";
  }
  function lineTileStyle(l, color, img) {
    var c = color || lineColor(l) || "#5B6B7C",
      s = "--lc:" + c + ";--lfg:" + (img ? "#FFFFFF" : fgOn(c));
    if (img)
      s += ";background:linear-gradient(180deg,rgba(0,0,0,.12),rgba(0,0,0,.6)),url(" + img + ") center/cover no-repeat";
    return s;
  }
  function lineTile(l, count, color, img, href) {
    var ps = P.filter(function (p) {
      return p.linha === l && p.i;
    }).slice(0, 3);
    return (
      "<" +
      (href ? 'a href="' + href + '"' : "div") +
      ' class="lt' +
      (img ? " has-img" : "") +
      '" style="' +
      esc(lineTileStyle(l, color, img)) +
      '"><span class="wm2" aria-hidden="true">' +
      esc(l.slice(0, 2)) +
      "</span>" +
      "<div><h3>" +
      esc(l) +
      '</h3><p class="num">' +
      count +
      (count === 1 ? " produto" : " produtos") +
      '</p></div><div class="stack">' +
      ps
        .map(function (p) {
          return "<span>" + imgHtml(p) + "</span>";
        })
        .join("") +
      "</div></" +
      (href ? "a" : "div") +
      ">"
    );
  }
  function drawLinesAdmin() {
    var b = $("#admBody");
    b.innerHTML =
      '<p class="sub">O fundo de cada linha pode ser uma cor ou uma imagem. A cor também é usada nos filtros e etiquetas da linha.</p><div class="lprev">' +
      LINHAS.map(function (l) {
        var v = LV[l.n];
        return (
          '<div class="lcell" data-l="' +
          esc(l.n) +
          '">' +
          lineTile(l.n, l.c, v.cor, v.img) +
          '<div class="ctl"><input type="color" data-lcol="' +
          esc(l.n) +
          '" value="' +
          esc(v.cor) +
          '" aria-label="Cor da linha ' +
          esc(l.n) +
          '"><code>' +
          esc(v.cor) +
          "</code>" +
          '<label class="btn btn-g">' +
          ic("upload") +
          'Imagem<input type="file" accept="image/*" class="sr" data-limg="' +
          esc(l.n) +
          '"></label>' +
          (v.img
            ? '<button type="button" class="btn btn-g" data-act="lrm" data-v="' + esc(l.n) + '">Remover imagem</button>'
            : "") +
          '</div><label class="d3in">' +
          ic("cube") +
          '<input type="url" data-l3d="' +
          esc(l.n) +
          '" value="' +
          esc(v.d3 || "") +
          '" placeholder="Link do 3D (opcional, pode colocar mais de um)" aria-label="Link do 3D da linha ' +
          esc(l.n) +
          '"></label></div>'
        );
      }).join("") +
      "</div>" +
      '<p style="margin-top:20px"><button class="btn btn-p" data-act="savelines">Publicar linhas</button></p>';
  }
  function refreshLineCell(l) {
    var cell = $$(".lcell").filter(function (x) {
      return x.dataset.l === l;
    })[0];
    if (!cell) return;
    var cnt =
        (
          LINHAS.filter(function (x) {
            return x.n === l;
          })[0] || {}
        ).c || 0,
      v = LV[l];
    var t = document.createElement("div");
    t.innerHTML = lineTile(l, cnt, v.cor, v.img);
    cell.replaceChild(t.firstChild, $(".lt", cell));
    $("code", cell).textContent = v.cor;
    var rm = $('[data-act="lrm"]', cell);
    if (v.img && !rm) {
      $(".ctl", cell).insertAdjacentHTML(
        "beforeend",
        '<button type="button" class="btn btn-g" data-act="lrm" data-v="' + esc(l) + '">Remover imagem</button>',
      );
    } else if (!v.img && rm) rm.remove();
  }
  function drawAdminTabKeep() {
    var keep = HD;
    drawAdminTab();
    HD = keep;
    $("#hC1").value = HD.c1;
    $("#hC2").value = HD.c2;
    $("#hEsc").value = Math.round(HD.esc * 100);
    $("#hEscV").textContent = Math.round(HD.esc * 100) + "%";
    $("#hMarca").checked = HD.marca;
    $("#hRm").hidden = !HD.img;
    $$(".crow code").forEach(function (c, i) {
      c.textContent = i ? HD.c2 : HD.c1;
    });
    drawHeroPrev();
  }
  function saveUser() {
    var u = $("#nuU").value.trim().toUpperCase(),
      p = $("#nuP").value,
      c = $("#nuC").value;
    ["nuU", "nuP", "nuC"].forEach(function (id) {
      fieldErr(id, "");
    });
    if (!/^[A-Z0-9._@-]{3,40}$/.test(u)) return fieldErr("nuU", "Use de 3 a 40 letras, números ou . _ @ -");
    if (p.length < 6) return fieldErr("nuP", "A senha precisa ter pelo menos 6 caracteres.");
    if (p !== c) return fieldErr("nuC", "As senhas não são iguais.");
    var salt = newSalt();
    hashPw(salt, p).then(function (h) {
      var ex = userOf(u);
      D.usuarios = (D.usuarios || [])
        .filter(function (x) {
          return x !== ex;
        })
        .concat([{ u: u, salt: salt, h: h }]);
      publish(ex ? "Senha do login " + u + " atualizada." : "Login " + u + " cadastrado.", "#/admin?tab=usuarios");
    });
  }
  function closeForm() {
    var w = $("#pform");
    if (w) w.remove();
    if (!$("#layer").children.length) document.body.style.overflow = "";
  }
  function fieldErr(id, msg) {
    var i = $("#" + id),
      f = i.closest(".field"),
      m = $(".msg", f);
    f.classList.toggle("err", !!msg);
    m.hidden = !msg;
    m.textContent = msg || "";
    if (msg) i.focus();
  }
  function saveForm(form) {
    var v = function (id) {
        return ($("#" + id).value || "").trim();
      },
      orig = form._orig;
    var c = v("f_c"),
      n = v("f_n");
    ["f_c", "f_n", "f_img", "f_ce", "f_ficha"].forEach(function (id) {
      fieldErr(id, "");
    });
    if (!c) return fieldErr("f_c", "Informe o código do produto.");
    if (c !== orig && BY.has(c)) return fieldErr("f_c", "Já existe um produto com o código " + c + ".");
    if (!n) return fieldErr("f_n", "Informe o nome do produto.");
    var bad = [
      ["f_img", "imagem"],
      ["f_ce", "certificado"],
      ["f_ficha", "ficha técnica"],
    ].filter(function (x) {
      return v(x[0]) && !isUrl(v(x[0]));
    })[0];
    if (bad) return fieldErr(bad[0], "O link da " + bad[1] + " precisa começar com https://");
    var mais = $$("#imRows input")
        .map(function (i) {
          return i.value.trim();
        })
        .filter(Boolean),
      mb = mais.filter(function (u) {
        return !isUrl(u);
      })[0];
    if (mb) {
      var mf = $("#imgMaisF");
      mf.classList.add("err");
      var mm = $(".msg", mf);
      mm.hidden = false;
      mm.textContent = "Todos os links de imagem precisam começar com https://";
      return;
    }
    if (mais.length && !v("f_img")) return fieldErr("f_img", "Informe a foto principal antes das imagens adicionais.");
    var sp = [];
    D.campos.forEach(function (f, i) {
      var x = v("sp_" + i);
      if (!x) return;
      var num = x.replace(/\./g, "").replace(",", ".");
      if (f.k === "num" && /^-?\d+(\.\d+)?$/.test(num)) sp.push([i, +num]);
      else if (f.k === "num" && /^-?\d+(\.\d+)?$/.test(x)) sp.push([i, +x]);
      else sp.push([i, x]);
    });
    var rec = {
      c: c,
      n: n,
      linha: v("f_linha"),
      familia: v("f_familia"),
      categoria: v("f_categoria"),
      situacao: v("f_situacao"),
      unidade: v("f_unidade"),
      ncm: fmtNcm(v("f_ncm")),
      desc: v("f_desc"),
      carac: v("f_carac"),
      aplic: v("f_aplic"),
      ficha: v("f_ficha"),
      sp: sp,
    };
    if (orig) {
      var ix = D.produtos.findIndex(function (p) {
        return p.c === orig;
      });
      D.produtos[ix] = rec;
    } else D.produtos.push(rec);
    var drop = function (arr) {
      return arr.filter(function (r) {
        return r.c !== orig && r.c !== c;
      });
    };
    D.imagens = drop(D.imagens);
    if (v("f_img")) D.imagens.push({ c: c, url: normImg(v("f_img")) });
    D.imgMais = D.imgMais || {};
    if (orig) delete D.imgMais[orig];
    delete D.imgMais[c];
    if (mais.length) D.imgMais[c] = mais.map(normImg);
    if (orig && orig !== c && D.gTop && D.gTop[orig]) {
      D.gTop[c] = D.gTop[orig];
      delete D.gTop[orig];
    }
    var oc =
      D.certificados.filter(function (r) {
        return r.c === orig;
      })[0] || {};
    D.certificados = drop(D.certificados);
    var ncr = { c: c, url: v("f_ce"), obs: v("f_obs") };
    if (v("f_cnum")) ncr.num = v("f_cnum");
    if (v("f_cval")) ncr.val = v("f_cval");
    if (v("f_cnorma")) ncr.norma = v("f_cnorma");
    if (v("f_cdc")) ncr.dc = v("f_cdc");
    if (ncr.num && oc.num === ncr.num) {
      if (oc.rev) ncr.rev = oc.rev;
      if (oc.emi) ncr.emi = oc.emi;
    }
    if (ncr.url || ncr.obs || ncr.num) D.certificados.push(ncr);
    if (orig && orig !== c) {
      SEL.list = SEL.list.map(function (x) {
        return x === orig ? c : x;
      });
      saveSel();
    }
    ensureLineColors();
    publish(
      orig ? "Produto " + c + " atualizado." : "Produto " + c + " cadastrado.",
      "#/catalogo?q=" + encodeURIComponent(c) + "&p=" + encodeURIComponent(c),
    );
  }
  function deleteProduct(c) {
    var p = BY.get(c);
    if (!p) return;
    ask({
      title: "Excluir o produto " + c + "?",
      text:
        p.n +
        ". O produto sai do catálogo junto com os links de imagem e certificado. Esta ação não pode ser desfeita pelo site.",
      ok: "Excluir produto",
      danger: true,
    }).then(function (ok) {
      if (!ok) return;
      D.produtos = D.produtos.filter(function (r) {
        return r.c !== c;
      });
      D.imagens = D.imagens.filter(function (r) {
        return r.c !== c;
      });
      D.certificados = D.certificados.filter(function (r) {
        return r.c !== c;
      });
      if (D.imgMais) delete D.imgMais[c];
      if (D.gTop) delete D.gTop[c];
      SEL.list = SEL.list.filter(function (x) {
        return x !== c;
      });
      saveSel();
      closeForm();
      publish("Produto " + c + " excluído.", S.view === "admin" ? "#/admin?tab=produtos" : "#/catalogo");
    });
  }

  /* ===================== ações ===================== */
  document.addEventListener("click", function (e) {
    var t = e.target.closest("[data-act]");
    if (!t) return;
    var a = t.dataset.act,
      c = t.dataset.c,
      v = t.dataset.v;
    switch (a) {
      case "open":
        e.preventDefault();
        openProduct(c, t.dataset.from || "grid");
        break;
      case "pick":
        e.preventDefault();
        e.stopPropagation();
        toggleSel(c);
        break;
      case "close":
        closeProduct();
        break;
      case "prev":
        stepProduct(-1);
        break;
      case "next":
        stepProduct(1);
        break;
      case "simg":
        var p = BY.get(S.p),
          k = +v;
        if (p && p.im && p.im[k]) {
          var mi = $(".s-img img");
          if (mi) {
            mi.dataset.fb = "";
            mi.src = p.im[k];
          }
          $$(".s-thumbs button").forEach(function (b) {
            b.setAttribute("aria-pressed", String(b === t));
          });
        }
        break;
      case "zoom":
        var p = BY.get(S.p);
        if (p && p.i) {
          var zs = ($(".s-img img") || {}).src || p.i;
          var lb = document.createElement("div");
          lb.className = "lb";
          lb.innerHTML =
            '<button aria-label="Fechar">' +
            ic("x") +
            '</button><img src="' +
            esc(zs) +
            '" alt="' +
            esc(p.n) +
            '" referrerpolicy="no-referrer" data-c="' +
            esc(p.c) +
            '">';
          lb.onclick = function () {
            lb.remove();
          };
          document.body.appendChild(lb);
          $("button", lb).focus();
        }
        break;
      case "mat":
        track(c, "downloads");
        break;
      case "waone":
        track(c, "exports");
        break;
      case "pdf":
        fichaPdf(c, t);
        break;
      case "pdfsel":
        fichaPdf(SEL.list.slice(), t);
        break;
      case "d3":
        open3d(v);
        break;
      case "d3t":
        open3d(v, +t.dataset.i);
        break;
      case "d3x":
        var dw = t.closest(".sw");
        if (dw) dw.remove();
        if (!$("#layer").children.length) document.body.style.overflow = "";
        break;
      case "selall":
        selectAll();
        break;
      case "wa":
        selProducts().forEach(function (p) {
          track(p.c, "exports");
        });
        break;
      case "goq":
        go({ view: "catalogo", q: $("#hq").value.trim() });
        break;
      case "grp":
        S.g = S.g === v ? "" : v;
        S.sg = "";
        S.linha = [];
        S.fam = [];
        S.shown = 48;
        pushState(true);
        updateResults();
        break;
      case "sgrp":
        S.sg = v;
        S.shown = 48;
        pushState(true);
        updateResults();
        break;
      case "linha":
        var i = S.linha.indexOf(v);
        if (i >= 0) S.linha.splice(i, 1);
        else S.linha.push(v);
        S.shown = 48;
        pushState(true);
        updateResults();
        break;
      case "clearf":
        Object.assign(S, {
          g: "",
          sg: "",
          q: "",
          linha: [],
          fam: [],
          cat: [],
          un: [],
          foto: false,
          cert: false,
          inat: false,
          shown: 48,
        });
        $("#q").value = "";
        pushState(true);
        updateResults();
        break;
      case "clear":
        ask({
          title: "Limpar a seleção?",
          text: "Os " + SEL.list.length + " produtos saem da sua seleção.",
          ok: "Limpar",
        }).then(function (ok) {
          if (!ok) return;
          SEL.list = [];
          SEL.dirty = false;
          saveSel();
          syncSel();
          if (S.view === "selecao") renderSelection();
        });
        break;
      case "xlsx":
        xlsxExport();
        break;
      case "skip":
        var mn = $("#app");
        if (mn) mn.focus();
        break;
      case "sitehtml":
        if (ADMIN) baixarSiteHtml(t);
        break;
      case "pendt":
        PS.t = v;
        drawAdminTab();
        break;
      case "pendxls":
        pendXls();
        break;
      case "trb":
        var ti = TRS.b.indexOf(v);
        if (ti >= 0) TRS.b.splice(ti, 1);
        else TRS.b.push(v);
        trSave();
        renderTreino();
        break;
      case "trall":
        TRS.all[v] = !TRS.all[v];
        renderTreino();
        break;
      case "trgo":
        if (TRS.b.length) trAsk();
        break;
      case "trdl":
        trDownload(v, t);
        break;
      case "mpzoom":
        mpZoom(v);
        break;
      case "mpnew":
        if (ADMIN) mpForm();
        break;
      case "mpedit":
        if (ADMIN) mpForm(v);
        break;
      case "mpdel":
        if (ADMIN) mpDel(v);
        break;
      case "mpvit":
        if (ADMIN) mpVitrine(v);
        break;
      case "mpsite":
        if (ADMIN) {
          var was = !!D.mktOff;
          if (was) delete D.mktOff;
          else D.mktOff = true;
          publish(
            was
              ? "Produtos de Marketing voltaram para o site."
              : "Produtos de Marketing fora do ar. Os visitantes não veem mais a página.",
            "#/admin?tab=mktprod",
          ).then(function (ok) {
            if (!ok) {
              if (was) D.mktOff = true;
              else delete D.mktOff;
            }
          });
        }
        break;
      case "mpexp":
        if (ADMIN) mpExport();
        break;
      case "mpimp":
        if (ADMIN) mpImport();
        break;
      case "matnew":
        if (ADMIN) matForm(v);
        break;
      case "matedit":
        if (ADMIN) {
          var mv = v.split("|");
          matForm(mv[0], mv[1]);
        }
        break;
      case "matdel":
        if (ADMIN) {
          var mv2 = v.split("|");
          matDel(mv2[0], mv2[1]);
        }
        break;
      case "matup":
        if (ADMIN) {
          var mv3 = v.split("|");
          matUp(mv3[0], mv3[1]);
        }
        break;
      case "trzoom":
        var lb2 = document.createElement("div");
        lb2.className = "lb";
        lb2.innerHTML =
          '<button aria-label="Fechar">' +
          ic("x") +
          '</button><img src="treino/thumbs/s-' +
          v +
          '.jpg" alt="Slide ' +
          +v +
          '">';
        lb2.onclick = function () {
          lb2.remove();
        };
        document.body.appendChild(lb2);
        $("button", lb2).focus();
        break;
      case "mkdl":
        mktDownload(v, t);
        break;
      case "copymsg":
        var done = function () {
          toast("Mensagem copiada");
        };
        try {
          navigator.clipboard.writeText(SEL.msg).then(done, function () {
            var ta = $("#msg");
            ta.select();
            toast("Texto selecionado: use Ctrl+C para copiar");
          });
        } catch (err) {
          var ta = $("#msg");
          ta.select();
          toast("Texto selecionado: use Ctrl+C para copiar");
        }
        break;
      /* admin */
      case "tab":
        if (!ADMIN) return;
        applyTheme();
        S.tab = v;
        pushState(true);
        $$(".tabs button").forEach(function (b) {
          b.setAttribute("aria-selected", String(b.dataset.v === v));
        });
        drawAdminTab();
        break;
      case "new":
        if (ADMIN) openForm(null);
        break;
      case "edit":
        if (ADMIN) {
          closeProduct(true);
          openForm(c);
        }
        break;
      case "del":
        if (ADMIN) deleteProduct(c);
        break;
      case "formdel":
        if (ADMIN) deleteProduct(c);
        break;
      case "imadd":
        var rs = $("#imRows");
        if (rs) {
          rs.insertAdjacentHTML("beforeend", imRow(""));
          var li = rs.lastElementChild.querySelector("input");
          li.focus();
        }
        break;
      case "imdel":
        var rw = t.closest(".imrow");
        if (rw) rw.remove();
        break;
      case "imup":
        var rw = t.closest(".imrow");
        if (rw && rw.previousElementSibling) rw.parentNode.insertBefore(rw, rw.previousElementSibling);
        break;
      case "imdown":
        var rw = t.closest(".imrow");
        if (rw && rw.nextElementSibling) rw.parentNode.insertBefore(rw.nextElementSibling, rw);
        break;
      case "formclose":
        closeForm();
        break;
      case "exp":
        if (ADMIN) exportBase(v);
        break;
      case "imp":
        if (ADMIN) openImport(v);
        break;
      case "impclose":
        closeImport();
        break;
      case "impapply":
        if (ADMIN) applyImport();
        break;
      case "logout":
        logout();
        break;
      case "deluser":
        if (!ADMIN || (D.usuarios || []).length < 2) return;
        ask({
          title: "Remover o login " + v + "?",
          text: "Essa pessoa deixa de entrar no painel administrativo.",
          ok: "Remover login",
          danger: true,
        }).then(function (ok) {
          if (!ok) return;
          D.usuarios = D.usuarios.filter(function (x) {
            return x.u !== v;
          });
          if (v === sessionUser()) SS.del("bp_admin");
          publish("Login " + v + " removido.", "#/admin?tab=usuarios");
        });
        break;
      case "saveappear":
        if (ADMIN) saveAppear();
        break;
      case "lrm":
        if (!ADMIN || !LV) return;
        LV[v].img = "";
        refreshLineCell(v);
        break;
      case "savelines":
        if (!ADMIN || !LV) return;
        D.linhaImg = D.linhaImg || {};
        var bad3 = Object.keys(LV).filter(function (l) {
          return (
            LV[l].d3 &&
            LV[l].d3
              .split(/[\s,;]+/)
              .filter(Boolean)
              .some(function (u) {
                return !isUrl(u);
              })
          );
        });
        if (bad3.length) {
          toast("O link do 3D da linha " + bad3[0] + " precisa começar com https://");
          return;
        }
        D.linha3d = {};
        Object.keys(LV).forEach(function (l) {
          if (LV[l].d3) D.linha3d[l] = LV[l].d3;
          D.linhas[l] = LV[l].cor;
          if (LV[l].img) D.linhaImg[l] = LV[l].img;
          else delete D.linhaImg[l];
        });
        publish("Linhas publicadas.", "#/admin?tab=linhas");
        break;
    }
  });
  document.addEventListener("change", function (e) {
    var t = e.target;
    if (t.dataset.trp) {
      var bl = trBloco(t.dataset.trp);
      if (bl) {
        var cur = trChosen(bl).map(function (p) {
            return p.c;
          }),
          k = cur.indexOf(t.value);
        if (t.checked && k < 0) cur.push(t.value);
        if (!t.checked && k >= 0) cur.splice(k, 1);
        TRS.sel[bl.id] = cur;
        trSave();
        renderTreino();
      }
      return;
    }
    if (t.dataset.trs) {
      TRS[t.dataset.trs] = t.checked;
      trSave();
      renderTreino();
      return;
    }
    if (t.dataset.f) {
      var arr = S[t.dataset.f],
        i = arr.indexOf(t.value);
      if (t.checked && i < 0) arr.push(t.value);
      if (!t.checked && i >= 0) arr.splice(i, 1);
      S.shown = 48;
      pushState(true);
      updateResults();
    } else if (t.dataset.t) {
      S[t.dataset.t] = t.checked;
      S.shown = 48;
      pushState(true);
      updateResults();
    } else if (t.dataset.limg && LV) {
      var l = t.dataset.limg,
        f = t.files[0];
      if (!f) return;
      shrinkImg(f, 48000, [720, 560, 440])
        .then(function (d) {
          LV[l].img = d;
          refreshLineCell(l);
        })
        .catch(function () {
          toast("Não consegui abrir essa imagem. Tente um JPG ou PNG.");
        });
    } else if (t.dataset.m) {
      SEL.mats[t.dataset.m] = t.checked;
      SEL.dirty = false;
      saveSel();
      renderSelection();
    }
  });
  document.addEventListener("input", function (e) {
    if (e.target.id === "ph") {
      SEL.phone = e.target.value;
      updWa();
    }
    if (e.target.id === "msg") {
      SEL.msg = e.target.value;
      SEL.dirty = true;
      updWa();
    }
    if (e.target.dataset && e.target.dataset.l3d != null && LV) {
      LV[e.target.dataset.l3d].d3 = e.target.value.trim();
    }
    if (e.target.dataset && e.target.dataset.lcol && LV) {
      var l = e.target.dataset.lcol;
      LV[l].cor = e.target.value.toUpperCase();
      refreshLineCell(l);
    }
  });
  document.addEventListener("keydown", function (e) {
    if (S.view === "gerador") return; // o gerador cuida das próprias teclas
    if (e.key === "Escape") {
      var lb = $(".lb");
      if (lb) {
        lb.remove();
        return;
      }
      var d3w = $(".d3w");
      if (d3w) {
        d3w.remove();
        if (!$("#layer").children.length) document.body.style.overflow = "";
        return;
      }
      if ($("#imp")) {
        closeImport();
        return;
      }
      if ($("#pform")) {
        closeForm();
        return;
      }
      if ($("#sw")) {
        closeProduct();
        return;
      }
    }
    var tag = document.activeElement && document.activeElement.tagName;
    var typing = /INPUT|TEXTAREA|SELECT/.test(tag);
    if ($("#sw") && !$("#pform") && !$(".lb") && !typing) {
      if (e.key === "ArrowLeft") stepProduct(-1);
      if (e.key === "ArrowRight") stepProduct(1);
    }
    if (e.key === "/" && !typing && !$("#layer").children.length) {
      e.preventDefault();
      (S.view === "home" ? $("#hq") : $("#q")).focus();
    }
    if (e.key === "Tab") {
      var m = $("#layer > .sw:last-child .mod, #layer > .sw:last-child .sheet");
      if (m) {
        var f = $$("a[href],button:not([disabled]),input,select,textarea,summary", m).filter(function (x) {
          return x.offsetParent !== null;
        });
        if (f.length) {
          var a = f[0],
            z = f[f.length - 1];
          if (e.shiftKey && document.activeElement === a) {
            e.preventDefault();
            z.focus();
          } else if (!e.shiftKey && document.activeElement === z) {
            e.preventDefault();
            a.focus();
          }
        }
      }
    }
  });
  window.addEventListener(
    "scroll",
    function () {
      var t = $("#top");
      if (t) t.classList.toggle("scrolled", window.scrollY > 4);
    },
    { passive: true },
  );

  /* ===================== Gerador de Artes =====================
     Aba #/gerador (ou #/gerador?p=CODIGO), abaixo do menu do Banco. O conteúdo fica em um Shadow DOM: os
     estilos, as id e os nomes de um não interferem no outro. Por isso o CSS e o HTML dela estão aqui, e não
     em #bp-css. Lê D direto da memória; os dados do representante ficam só no aparelho (localStorage
     "ilumi-gerador-*"). GER é criado na primeira abertura e reaproveitado; a tela de baixo fica como estava. */
  var GER = null;
  function geradorAbrir(codigo) {
    document.body.className = "v-gerador";
    navCurrent();
    if (!GER) GER = geradorCriar();
    if (GER.tela.hidden) {
      GER.tela.hidden = false;
      GER.voltar.hidden = !$("#sw"); // veio da página de um produto
      geradorBaixo(true);
    }
    GER.entrar(codigo);
  }
  function geradorFechar() {
    if (!GER || GER.tela.hidden) return;
    GER.sair();
    GER.tela.hidden = true;
    geradorBaixo(false);
  }
  function geradorBaixo(sim) {
    ["app", "layer", "selbar"].forEach(function (id) {
      document.getElementById(id).inert = sim;
    });
    document.getElementById("layer").hidden = sim;
    document.documentElement.style.overflow = sim ? "hidden" : "";
  }
  /* Trocar de produto dentro do gerador atualiza o endereço, sem criar um passo a mais no "voltar". */
  function geradorProduto(c) {
    S.p = c;
    pushState(true);
  }
  function geradorCriar() {
const tela = document.createElement('div'), raiz = tela.attachShadow({ mode: 'open' });
tela.id = 'gerador'; tela.hidden = true;
raiz.innerHTML = `<style>
:host{all:initial;position:fixed;inset:var(--topo,64px) 0 0;z-index:70;overflow:auto;overscroll-behavior:contain;background:var(--fundo);-webkit-text-size-adjust:100%;color-scheme:dark;--fundo:#04160D;--sup:#0C2A1A;--sup2:#143A25;--linha:rgba(255,255,255,.12);--txt:#F1F7F3;--sub:#A9C2B3;--lima:#B2DE26;--escuro:#062816;--foto:#0E6B35;--erro:#FF9A90}
*{box-sizing:border-box;min-width:0}
[hidden],:host([hidden]){display:none!important}
.corpo-g{height:100%;display:flex;flex-direction:column;min-height:100%;background:radial-gradient(90% 60% at 50% 38%,#0B3D23,transparent 75%) no-repeat,var(--fundo);color:var(--txt);font:500 16px/1.45 Montserrat,"Segoe UI",Arial,sans-serif;overflow-x:clip;-webkit-font-smoothing:antialiased}
button,input,textarea{font:inherit;color:inherit}
button{cursor:pointer;touch-action:manipulation;border:0;background:none;padding:0}
h2,p{margin:0}h2{font-size:20px;line-height:1.2;font-weight:800;letter-spacing:-.01em}
small,.sub{color:var(--sub);font-size:14px}
:focus-visible{outline:3px solid var(--lima);outline-offset:2px}
svg.i{width:22px;height:22px;fill:none;stroke:currentColor;stroke-width:1.9;stroke-linecap:round;stroke-linejoin:round;flex:none}

.topo{flex:none;height:52px;padding:0 10px 0 18px;display:flex;align-items:center;gap:6px}.topo h1{margin:0 auto 0 0;font-size:16px;font-weight:800;white-space:nowrap}#voltar{margin-left:-14px}
.ico{width:44px;height:44px;border-radius:50%;display:grid;place-items:center;flex:none}.ico:hover{background:var(--sup2)}
#abreDados{display:flex;align-items:center;gap:8px;height:44px;padding:0 11px;border-radius:22px;font-size:14px;font-weight:700;white-space:nowrap}#abreDados:hover{background:var(--sup2)}#abreDados span,.so-pc{display:none}
#abreDados.falta{background:var(--sup2);color:var(--lima);padding:0 14px 0 11px}#abreDados.falta span{display:inline}

main{flex:1;min-height:480px;padding:4px 0 calc(14px + env(safe-area-inset-bottom));display:flex;flex-direction:column;gap:12px}
.lado{display:contents}
#atual{order:1;margin:0 16px;display:flex;align-items:center;gap:12px;text-align:left;background:var(--sup);border:1px solid var(--linha);border-radius:16px;padding:8px 14px 8px 8px;min-height:66px}
#atual:hover{background:var(--sup2)}
#atual img,.res img{background:var(--foto);border-radius:10px;object-fit:contain;padding:4px;flex:none}
#atual img{width:48px;height:48px}#atual div{flex:1}
#atual b{display:block;font-size:15px;line-height:1.3;font-weight:700;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}#atual small{display:block;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
#atual em{font-style:normal;font-weight:700;font-size:14px;color:var(--lima)}

.palco{order:2;flex:1;min-height:250px;container-type:size;position:relative}
.tpls{--w:min(80cqw,calc((100cqh - 10px)*var(--ar,.8)));height:100%;display:flex;align-items:center;gap:18px;overflow-x:auto;overscroll-behavior-x:contain;scroll-snap-type:x mandatory;scrollbar-width:none;padding:0 calc(50cqw - var(--w)/2)}
.tpls::-webkit-scrollbar{display:none}
.tpls button{flex:none;width:var(--w);scroll-snap-align:center;display:grid;gap:10px;justify-items:center;opacity:.5}
.tpls button[aria-pressed=true]{opacity:1}
.tpls canvas{width:100%;height:auto;aspect-ratio:var(--ar,.8);display:block;border-radius:12px;background:var(--sup2);box-shadow:0 0 0 1px var(--linha),0 18px 40px -12px rgba(0,0,0,.6)}
.tpls b{font-size:15px;line-height:20px;font-weight:700}

.nomes{order:3;margin:-6px 16px 0;display:flex;justify-content:center;gap:4px}.nomes button{min-height:44px;padding:0 11px;font-size:14px;font-weight:600;color:var(--sub);white-space:nowrap;position:relative}.nomes button[aria-pressed=true]{color:var(--txt);font-weight:800}.nomes button[aria-pressed=true]::after{content:"";position:absolute;left:11px;right:11px;bottom:6px;height:3px;border-radius:2px;background:var(--lima)}
.seg{order:3;margin:0 16px;display:grid;grid-template-columns:repeat(3,1fr);background:var(--sup);border-radius:22px;padding:3px}
.seg button{min-height:40px;border-radius:20px;font-size:14px;font-weight:700;color:var(--sub);display:flex;align-items:center;justify-content:center;gap:8px}
.seg i{width:11px;border:2px solid currentColor;border-radius:3px;flex:none}
.seg button[aria-pressed=true]{background:var(--sup2);color:var(--txt)}

.acoes{order:4;margin:0 16px;display:grid;grid-template-columns:auto auto 1fr;gap:10px}
.btn{display:inline-flex;align-items:center;justify-content:center;gap:9px;min-height:54px;padding:0 18px;border-radius:27px;background:var(--sup2);font-weight:800;font-size:15px;line-height:1.1;white-space:nowrap}
.btn:hover{background:#1B4A30}.btn:active{scale:.98}.btn:disabled{opacity:.6;cursor:progress}
.p{background:var(--lima);color:var(--escuro)}.p:hover{background:#C2EC3A}
.acoes .btn:not(.p){flex-direction:column;gap:2px;font-size:12px;font-weight:700;padding:0 14px;border-radius:18px;background:none;color:var(--txt)}
.acoes.sem-share{grid-template-columns:auto 1fr}

.campo{display:grid;gap:7px}.campo label,legend{font-weight:700;font-size:14px;padding:0}
input[type=text],input[type=search],input[type=tel],input[type=email],textarea{width:100%;min-height:50px;padding:12px 14px;border:1px solid #5F8570;border-radius:12px;background:rgba(0,0,0,.22);font-size:16px}
::placeholder{color:#93AE9E;opacity:1}
textarea{resize:vertical;line-height:1.45}
input:focus,textarea:focus{outline:2px solid var(--lima);outline-offset:0;border-color:transparent}
.erro input{border-color:var(--erro)}.msg{color:var(--erro);font-size:14px;font-weight:600}
.form{display:grid;gap:16px}
.chave{display:flex;align-items:center;gap:14px;font-weight:700;font-size:15px;cursor:pointer;min-height:44px}.chave span{flex:1}.chave small{display:block;font-weight:500}
.chave input{appearance:none;width:50px;height:30px;border-radius:15px;background:#46604F;margin:0;position:relative;flex:none;cursor:pointer}.chave input::before{content:"";position:absolute;width:24px;height:24px;left:3px;top:3px;border-radius:50%;background:#fff}.chave input:checked{background:var(--lima)}.chave input:checked::before{translate:20px 0;background:var(--escuro)}
.grupos{border-top:1px solid var(--linha)}.grupos details{border-bottom:1px solid var(--linha)}
summary{cursor:pointer;min-height:60px;padding:8px 2px;display:flex;align-items:center;gap:14px;list-style:none}summary::-webkit-details-marker{display:none}
summary span{flex:1}summary b{display:block;font-size:15px;line-height:1.35}summary small{display:block;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
summary::after{content:"";width:8px;height:8px;margin:-4px 6px 0 0;border:solid var(--sub);border-width:0 2px 2px 0;rotate:45deg;flex:none}details[open]>summary::after{rotate:225deg;margin-top:4px}details[open]>summary small{display:none}
details>.form{padding:2px 2px 20px}
fieldset{border:0;margin:0;padding:0}
.op{display:flex;gap:12px;align-items:flex-start;padding:10px 2px;cursor:pointer;line-height:1.4;font-size:15px}.op input{width:22px;height:22px;margin:0;accent-color:var(--lima);flex:none}.op:has(:disabled){opacity:.5;cursor:default}
.sug{display:grid;gap:8px}.sug button{border:1px solid var(--linha);border-radius:12px;text-align:left;padding:11px 14px;font-size:14px;line-height:1.4}.sug button:hover{background:var(--sup2)}
.fotos{display:flex;gap:10px;flex-wrap:wrap}.fotos button{border-radius:12px;padding:4px;background:var(--foto)}.fotos button[aria-pressed=true]{box-shadow:0 0 0 2px var(--fundo),0 0 0 4px var(--lima)}.fotos img{width:58px;height:58px;object-fit:contain;display:block}
.link{color:var(--lima);font-weight:700;font-size:14px;min-height:44px;justify-self:start}.link:hover{text-decoration:underline;text-underline-offset:3px}
.vazio{padding:16px 0;color:var(--sub)}

#editar>header{display:flex;align-items:center;gap:14px;margin-bottom:16px}#editar>header h2{flex:1}
#mini{height:84px;width:auto;border-radius:6px;display:block}
#editar>header .btn{min-height:44px}

dialog.folha{border:0;padding:0;margin:auto auto 0;width:100%;max-width:100%;max-height:92dvh;background:var(--sup);color:inherit;border-radius:22px 22px 0 0;overflow:auto;overscroll-behavior:contain}
dialog::backdrop{background:rgba(1,10,5,.72)}
dialog.folha>header{position:sticky;top:0;z-index:2;background:var(--sup);display:flex;align-items:center;justify-content:space-between;padding:14px 12px 10px 20px}
.corpo{padding:4px 20px calc(24px + env(safe-area-inset-bottom));display:grid;gap:18px}
#dlg-produto{height:92dvh}#dlg-produto .fixo{position:sticky;top:68px;z-index:2;background:var(--sup);padding:0 20px 8px}
.busca{position:relative}.busca input{padding-left:46px}.busca svg{position:absolute;left:14px;top:14px;color:var(--sub)}
.chips{display:flex;gap:8px;overflow-x:auto;margin:0 -20px;padding:12px 20px 6px;scrollbar-width:none}.chips::-webkit-scrollbar{display:none}
.chips button{flex:none;min-height:40px;padding:0 16px;border-radius:20px;background:var(--sup2);font-size:14px;font-weight:600}.chips button[aria-pressed=true]{background:var(--lima);color:var(--escuro)}
.res{list-style:none;margin:0;padding:0 20px 28px;display:grid;grid-template-columns:repeat(auto-fill,minmax(148px,1fr));gap:18px 12px}
.res li:not(:has(img)){grid-column:1/-1}
.res button:not(.link){width:100%;display:grid;gap:8px;text-align:left;align-content:start;border-radius:14px}
.res img{width:100%;aspect-ratio:1;height:auto;border-radius:14px;padding:14px}.res button:hover img{background:#118242}
.res b{display:block;font-size:14px;line-height:1.3;font-weight:700}.res small{display:block}
.hist{display:grid;grid-template-columns:repeat(auto-fill,minmax(140px,1fr));gap:18px 14px}.hist img{width:100%;border-radius:10px;display:block}.hist>div>button:first-child{text-align:left;width:100%;display:grid;gap:8px}.hist b{font-size:14px;line-height:1.3}
#saida{display:grid;grid-template-columns:repeat(auto-fit,minmax(220px,1fr));gap:22px;justify-items:center}#saida>div{display:grid;gap:10px;width:100%;max-width:360px;align-content:start}
#saida img{width:100%;max-height:44dvh;object-fit:contain;border-radius:10px}
.par{display:grid;grid-template-columns:repeat(3,1fr);gap:8px}.par .btn{min-height:46px;padding:0 6px;font-size:14px}
#todas{display:flex;gap:10px;flex-wrap:wrap;justify-content:center}
#aviso{position:fixed;left:50%;bottom:calc(96px + env(safe-area-inset-bottom));translate:-50% 0;z-index:50;background:#fff;color:var(--escuro);border-radius:14px;padding:13px 20px;font-weight:700;font-size:15px;width:max-content;max-width:calc(100vw - 32px);border:0;margin:0;inset-inline-end:auto;top:auto}

@media(max-width:959px){
  .tpls b{display:none}
  #editar{position:fixed;inset:auto 0 0;z-index:30;max-height:80dvh;overflow:auto;overscroll-behavior:contain;background:var(--sup);border-radius:22px 22px 0 0;padding:16px 20px calc(24px + env(safe-area-inset-bottom));box-shadow:0 -20px 60px rgba(0,0,0,.6);visibility:hidden;translate:0 100%}
  #editar.aberta{visibility:visible;translate:0 0}
  #editar>header{position:sticky;top:-16px;z-index:2;background:var(--sup);margin:-16px -20px 14px;padding:14px 20px 10px}
}
@media(min-width:960px){
  .topo{height:60px;width:100%;max-width:1560px;margin:auto;padding:0 28px;gap:10px}.topo h1{font-size:20px}
  #abreHist{display:flex;width:auto;gap:8px;padding:0 14px;border-radius:22px;font-size:14px;font-weight:700}#abreHist span,#abreDados span{display:inline}
  main{width:100%;display:grid;grid-template-rows:minmax(0,1fr);grid-template-columns:400px minmax(0,1fr);gap:28px;padding:4px 28px 24px;max-width:1560px;margin:auto}
  .lado{display:flex;flex-direction:column;gap:14px;min-height:0}.lado>*{margin:0;flex:none}
  .nomes{display:none}#atual{margin:0;padding:10px 18px 10px 10px}#atual img{width:60px;height:60px}
  .seg{order:2}#editar{order:3;flex:1!important;min-height:0;overflow:auto;background:var(--sup);border:1px solid var(--linha);border-radius:16px;padding:18px;scrollbar-width:thin;scrollbar-color:var(--sup2) transparent}
  #editar>header .btn,#mini{display:none}
  .tpls{justify-content:center;gap:26px;padding:0;overflow:visible}
  .tpls button{width:min(21cqw,calc((100cqh - 40px)*var(--ar,.8)*.55));opacity:.75}.tpls button:hover{opacity:1}
  .tpls button[aria-pressed=true]{width:min(46cqw,calc((100cqh - 40px)*var(--ar,.8)))}
  .acoes{grid-template-columns:1fr 1.4fr}.acoes.sem-share{grid-template-columns:1fr}#abreEditar{display:none}
  .acoes .btn:not(.p){flex-direction:row;gap:9px;font-size:15px;font-weight:800;border-radius:27px;background:var(--sup2)}
  dialog.folha{margin:auto;width:min(720px,calc(100% - 48px));max-height:86dvh;border-radius:22px}#dlg-produto{height:86dvh;width:min(940px,calc(100% - 48px))}#pronta{width:min(940px,calc(100% - 48px))}#dlg-dados{width:min(480px,100%)}
  .res{grid-template-columns:repeat(auto-fill,minmax(160px,1fr))}
  #aviso{bottom:40px}
}
@media(prefers-reduced-motion:no-preference){.tpls button{transition:opacity .2s}.btn{transition:background .15s,scale .1s}#editar{transition:translate .28s cubic-bezier(.16,1,.3,1),visibility .28s}.chave input::before{transition:translate .15s}dialog.folha[open]{animation:sobe .28s cubic-bezier(.16,1,.3,1)}@keyframes sobe{from{translate:0 40px;opacity:0}}}
</style><div class="corpo-g">
<header class="topo"><button class="ico" id="voltar" aria-label="Voltar ao produto"><svg class="i" viewBox="0 0 24 24" aria-hidden="true"><path d="M15 5l-7 7 7 7"/></svg></button><h1>Gerador de Artes</h1>
  <button class="ico" id="abreHist" aria-label="Histórico"><svg class="i" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 7v5l3 2"/><circle cx="12" cy="12" r="9"/></svg><span class="so-pc">Histórico</span></button>
  <button id="abreDados" aria-label="Meus dados de contato"><svg class="i" viewBox="0 0 24 24" aria-hidden="true"><path d="M4 21c1-5 4-7 8-7s7 2 8 7"/><circle cx="12" cy="8" r="4"/></svg><span>Seu contato</span></button>
</header>

<main>
  <div class="lado">
    <button id="atual" aria-label="Trocar produto"></button>
    <div class="nomes" id="nomes" role="group" aria-label="Modelo"></div>
    <div class="seg" id="fmts" role="group" aria-label="Formato"></div>
    <section id="editar" aria-label="Personalizar">
      <header><canvas id="mini" aria-hidden="true"></canvas><h2>Personalizar</h2><button class="btn p" id="fechaEditar">Pronto</button></header>
      <div class="form">
        <div class="campo"><label for="preco">Preço ou condição</label><input type="text" id="preco" maxlength="40" placeholder="Opcional"></div>
        <div class="campo"><label for="extra">Informação adicional</label><input type="text" id="extra" maxlength="70" placeholder="Ex.: prazo, pedido mínimo"></div>
        <label class="chave"><span>QR Code<small>Abre a conversa no seu WhatsApp</small></span><input type="checkbox" role="switch" id="comQr"></label>
        <div class="grupos">
        <details id="g-foto"><summary><span><b>Foto do produto</b><small id="v-foto"></small></span></summary><div class="form"><div class="fotos" id="fotos" role="group" aria-label="Foto do produto"></div></div></details>
        <details data-campo="chamada"><summary><span><b>Chamada</b><small id="v-chamada"></small></span></summary><div class="form"><textarea id="chamada" rows="3" maxlength="140" aria-label="Chamada"></textarea><div class="sug" id="sug"></div></div></details>
        <details data-campo="impacto"><summary><span><b>Título da oferta</b><small id="v-impacto"></small></span></summary><div class="form"><input type="text" id="impacto" maxlength="60" aria-label="Título da oferta"></div></details>
        <details data-campo="dif"><summary><span><b>Diferenciais</b><small id="v-dif"></small></span></summary><div class="form"><fieldset><legend>Escolha até três</legend><div id="dif"></div></fieldset></div></details>
        <details data-campo="specs"><summary><span><b>Dados em destaque</b><small id="v-specs"></small></span></summary><div class="form"><fieldset><legend>Escolha até três</legend><div id="specs"></div></fieldset></div></details>
        <details><summary><span><b>Outros textos</b><small id="v-ajustes"></small></span></summary><div class="form"><div class="campo"><label for="nome">Nome do produto na arte</label><input type="text" id="nome" maxlength="90"><small id="nomeBanco"></small></div><div class="campo" data-campo="sub"><label for="sub">Dados técnicos</label><input type="text" id="sub" maxlength="90"></div><div class="campo" data-campo="desc"><label for="desc">Descrição</label><textarea id="desc" rows="4" maxlength="420"></textarea></div><button class="link" id="restaurar">Restaurar textos do banco</button></div></details>
        </div>
      </div>
    </section>
    <div class="acoes" id="acoes">
      <button class="btn" id="abreEditar"><svg class="i" viewBox="0 0 24 24" aria-hidden="true"><path d="M4 7h9M19 7h1M4 17h1M11 17h9"/><circle cx="16" cy="7" r="2.6"/><circle cx="8" cy="17" r="2.6"/></svg>Editar</button>
      <button class="btn" id="baixar"><svg class="i" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 4v11M7.500 11l4.500 4.500 4.500-4.500M5 20h14"/></svg>Baixar</button>
      <button class="btn p" id="compartilhar"><svg class="i" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 15V4M7.500 8.500 12 4l4.500 4.500M5 13v7h14v-7"/></svg>Compartilhar</button>
    </div>
  </div>
  <section class="palco" aria-label="Modelos da arte"><div class="tpls" id="tpls"></div></section>
</main>

<dialog id="dlg-produto" class="folha " aria-labelledby="dlg-produto-t"><header><h2 id="dlg-produto-t">Escolha o produto</h2><button class="ico x" type="button" aria-label="Fechar"><svg class="i" viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18"/></svg></button></header><div class="fixo"><div class="busca"><svg class="i" viewBox="0 0 24 24" aria-hidden="true"><path d="m16.500 16.500 4.500 4.500"/><circle cx="11" cy="11" r="7"/></svg><input type="search" id="q" placeholder="Buscar nome ou código" aria-label="Buscar produto por nome, código, categoria ou linha" autocomplete="off" enterkeyhint="search"></div><div class="chips" id="grupos" role="group" aria-label="Filtrar por linha"></div><small id="conta" role="status"></small></div><ul class="res" id="res"></ul></dialog>
<dialog id="dlg-dados" class="folha " aria-labelledby="dlg-dados-t"><header><h2 id="dlg-dados-t">Seu contato na arte</h2><button class="ico x" type="button" aria-label="Fechar"><svg class="i" viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18"/></svg></button></header><form id="dados" class="corpo" novalidate>
  <p class="sub">Preencha uma vez. Fica salvo só neste aparelho.</p>
  <div class="campo"><label for="r-nome">Nome</label><input type="text" id="r-nome" autocomplete="name" maxlength="50"><span class="msg" hidden>Informe seu nome.</span></div>
  <div class="campo"><label for="r-fone">WhatsApp</label><input type="tel" id="r-fone" autocomplete="tel-national" placeholder="(00) 00000-0000" maxlength="20"><span class="msg" hidden>Informe o número com DDD.</span></div>
  <div class="campo"><label for="r-email">E-mail (opcional)</label><input type="email" id="r-email" autocomplete="email" maxlength="60"></div>
  <div class="campo"><label for="r-regiao">Região de atendimento (opcional)</label><input type="text" id="r-regiao" maxlength="50" placeholder="Ex.: Interior de São Paulo"></div>
  <div class="campo"><label for="r-insta">Instagram (opcional)</label><input type="text" id="r-insta" maxlength="40" placeholder="@seuperfil" autocapitalize="off"></div>
  <button class="btn p">Salvar</button>
</form></dialog>
<dialog id="dlg-hist" class="folha " aria-labelledby="dlg-hist-t"><header><h2 id="dlg-hist-t">Histórico</h2><button class="ico x" type="button" aria-label="Fechar"><svg class="i" viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18"/></svg></button></header><div class="corpo"><p class="sub" id="histTxt"></p><div class="hist" id="hist"></div></div></dialog>
<dialog id="pronta" class="folha " aria-labelledby="pronta-t"><header><h2 id="pronta-t">Arte pronta</h2><button class="ico x" type="button" aria-label="Fechar"><svg class="i" viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18"/></svg></button></header><div class="corpo"><div id="saida"></div><div id="todas"></div><div class="campo"><label for="legenda">Legenda para a publicação</label><textarea id="legenda" rows="7"></textarea><button class="btn" id="copiar">Copiar legenda</button><small>No PDF, os botões da arte abrem o seu WhatsApp.</small></div></div></dialog>
<div id="aviso" role="status" popover="manual"></div>
</div>`;
document.body.append(tela);
new ResizeObserver(() => tela.style.setProperty('--topo', Math.round(document.getElementById('top').getBoundingClientRect().bottom) + 'px')).observe(document.getElementById('top'));
document.addEventListener('click', e => { if (!tela.hidden && e.target.closest('a[href="#/gerador"]')) e.preventDefault(); });   // já está na aba
const CONFIG = { FOTO_PX: 1600, MINI_PX: 240, HISTORICO_MAX: 30 };   // tamanho das fotos pedidas ao Google Drive e artes guardadas

/* ---------- dados do Banco prontos para a arte ---------- */
const Banco = (() => {
  let produtos = [], porCodigo = new Map();

  const norm = s => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
  const driveId = u => { const m = /[?&]id=([\w-]+)/.exec(u || '') || /\/d\/([\w-]+)/.exec(u || ''); return m ? m[1] : null; };
  const fotoUrl = (u, px) => { const id = driveId(u); return id ? `https://lh3.googleusercontent.com/d/${id}=w${px}-rp` : u; };

  /* Os nomes do banco são abreviados ("CJ INTER SIMPLES 10A 250V~ SLIM"). Aqui só se escrevem as
     abreviações por extenso e se separa o nome em partes, para a arte ter hierarquia:
     linha, produto, dados técnicos e embalagem. Nenhuma informação é acrescentada. */
  const EXTENSO = {
    'CJ': 'Conjunto', 'INTER': 'Interruptor', 'MODULO': 'Módulo', 'MODULOS': 'Módulos', 'EXTENSAO': 'Extensão', 'EXT': 'Extensão',
    'CORDAO': 'Cordão', 'FEMEA': 'Fêmea', 'SAIDA': 'Saída', 'SAIDAS': 'Saídas', 'MOVEL': 'Móvel', 'MOVEIS': 'Móveis', 'MACICO': 'Maciço', 'MACICOS': 'Maciços',
    'ECONOMICA': 'Econômica', 'ECONOMICO': 'Econômico', 'ECON': 'Econômico', 'PCS': 'peças', 'PECAS': 'peças', 'RETANG': 'Retangular',
    'SEPAR': 'Separadas', 'DISJ': 'Disjuntor', 'UNIP': 'Unipolar', 'BIP': 'Bipolar', 'RELE': 'Relé', 'RELES': 'Relés', 'TRES': '3',
    'LUMINARIA': 'Luminária', 'ABRACADEIRA': 'Abraçadeira', 'CONEXAO': 'Conexão', 'ILUMINACAO': 'Iluminação', 'PRESENCA': 'Presença',
    'PROTECAO': 'Proteção', 'FIXACAO': 'Fixação', 'ELETRICA': 'Elétrica', 'ELETRICO': 'Elétrico', 'FUNCAO': 'Função', 'FUNCOES': 'Funções', 'AREA': 'Área',
    'DISTRIBUICAO': 'Distribuição', 'FUSIVEL': 'Fusível', 'DIVISORIA': 'Divisória', 'LAMPADAS': 'Lâmpadas', 'LAMPADA': 'Lâmpada', 'ELETRONICA': 'Eletrônica',
    'ELETRONICO': 'Eletrônico', 'AUTOMATICA': 'Automática', 'AUTOMATICO': 'Automático', 'VENTILACAO': 'Ventilação', 'AUTOFUSAO': 'Autofusão', 'FOTOCELULA': 'Fotocélula',
    'RECEPT': 'Receptáculo', 'RECEPTACULO': 'Receptáculo', 'TELEBRAS': 'Telebrás', 'TENSAO': 'Tensão', 'INTERMEDIARIO': 'Intermediário', 'ARTICUL': 'Articulação',
    'SOBR': 'Sobrepor', 'SOB': 'Sobrepor', 'RED': 'Redondo', 'EMB': 'Embutir', 'DF': 'Dupla Face', 'VIAS': 'Vias', 'QUADRUPLA': 'Quádrupla'
  };
  const SIGLA = /^(USB|HDMI|CFTV|DIN|CDT|LED|LEDS|TV|PVC|PP|NA|I9|T|NEMA\/DIN)$/;
  const COR_SIGLA = { BR: 'branca', PT: 'preta', CZ: 'cinza', VM: 'vermelha', VERM: 'vermelha', AM: 'amarela', AZ: 'azul', VD: 'verde' };
  const LIGACOES = [[/\bQuadro Distribuição/, 'Quadro de Distribuição'], [/\bFiltro Linha/, 'Filtro de Linha'], [/\bProtetor Tomada/, 'Protetor de Tomada'],
    [/\bCaixa (Luz|Passagem)/, 'Caixa de $1'], [/\bSaída Fio/, 'Saída de Fio'], [/\bTomada Antena TV/, 'Tomada para Antena de TV'], [/\bTomada (Telefone|Rede)/, 'Tomada de $1'],
    [/\b(Variador|Controle) (Luz|Ventilação)/, '$1 de $2'], [/\bSensor Presença/, 'Sensor de Presença'], [/\bTeste Tensão/, 'Teste de Tensão'],
    [/\bCanaleta Painel/, 'Canaleta para Painel'], [/\bExtensão Enrolar/, 'Extensão de Enrolar'],
    [/\b([2-9]) Interruptor\b/g, '$1 Interruptores'], [/(\d\/\d+|\b[2-9]|\b\d{2}) Disjuntor\b/, '$1 Disjuntores'], [/\bInterruptores Paralelo\b/, 'Interruptores Paralelos']];
  const corDe = carac => { const m = /(?:^|\n)•?\s*Cor:\s*([^\n]+)/i.exec(carac || ''); return m ? m[1].trim() : ''; };
  const medida = w => w.replace(/(\d)[Xx](?=\d)/g, '$1x').replace(/(\d)(V~|V|W|A|mm|cm|m)(?=$|\/)/g, '$1 $2').replace(/HZ$/, ' Hz');

  function nomear(p) {
    let s = ' ' + String(p.n || '').trim().replace(/^\d{5,}\s+/, '').replace(/PLUG\.T/, 'PLUGUE T').replace(/~(?=[A-Z])/g, '~ ').replace(/250VCA/, '250V~')
      .replace(/ S\/ EMB DF/, ' DF').replace(/ CH (?=\d VIAS)/, ' ').replace(/\s*-\s*(PCT|CX|POTE|SACO)\b/g, ' - $1').replace(/\s+/g, ' ') + ' ';
    let emb = '';
    s = s.replace(/ (?:- )?(PCT|CX|POTE|SACO) (?:C\/ ?)?(\d+)(?: (?:PCS?|PECAS))?(?= )/, (_, t, n) => { emb = { PCT: 'Pacote', CX: 'Caixa', POTE: 'Pote', SACO: 'Saco' }[t] + ' com ' + n + ' peças'; return ''; })
      .replace(/ C\/ ?(\d+) (?:PCS|PECAS)(?= )/, (_, n) => { emb = 'Embalagem com ' + n + ' peças'; return ''; }).replace(/ (\d+) (?:PCS|PECAS)(?= )/, (_, n) => { emb = 'Embalagem com ' + n + ' peças'; return ''; }).replace(/ (IMPORTADO|IMPORT|EC)(?= )/g, '');
    // a linha vai para o seu próprio lugar na arte
    const noNome = / (SLIM|VIVAZ|STYLUS|SAFIRA|I9)(?= )/.exec(s);
    const lin = p.linha ? (/^sobrepor$/i.test(p.linha) ? '' : p.linha) : noNome ? noNome[1].charAt(0) + noNome[1].slice(1).toLowerCase() : '';
    if (lin) s = s.replace(new RegExp(' (ILUMI )?' + lin.split(' ')[0] + '(?= )', 'i'), '').replace(/ STYL(?= )/, '');
    const ficha = corDe(p.carac); let cor = '', temCor = /\b(PRET[AO]|BRANC[AO]|CINZA|AMAREL[AO]|VERMELH[AO]|AZUL)\b/.test(s);
    const amp = new Set(s.match(/(?<= )\d+A(?= )/g)), tec = [], resto = [];
    for (const w of s.trim().split(' ')) {
      if (COR_SIGLA[w]) { cor = ficha || COR_SIGLA[w]; continue; }
      const tecnico = /^2P(\+T)?$/.test(w) || (/^\d+A$/.test(w) && amp.size < 2) || /^[\d/.,]+(V~?|W)(\/\d+W)?$/.test(w) || /^[\d,.]+([Xx]\d+)+(mm)?$/.test(w) || /^[\d,]+(m|mm)$/.test(w)
        || /^\d+["º°]$/.test(w) || /^(BIVOLT|BIV)$/.test(w) || /HZ$/.test(w) || /^\d+W\/\d+W$/.test(w);
      if (tecnico) { const v = /^BIV/.test(w) ? 'Bivolt' : medida(w); if (!tec.includes(v)) tec.push(v); } else resto.push(w);
    }
    if (!cor && ficha && !temCor) cor = ficha;
    let nome = resto.map(w => {
      if (w === 'C/') return 'com'; if (w === 'S/') return 'sem'; if (w === 'P/') return 'para';
      if (EXTENSO[w]) return EXTENSO[w];
      if (/^\d+A$/.test(w)) return medida(w);
      if (/\d/.test(w) || SIGLA.test(w)) return w;
      return w.charAt(0) + w.slice(1).toLowerCase();
    }).join(' ').replace(/\s+-(\s+|$)/g, ' ').replace(/ (De|Em|Para|Com|Sem|E|Ou|Da|Do)(?= )/g, m => m.toLowerCase()).trim();
    LIGACOES.forEach(([de, para]) => { nome = nome.replace(de, para); });
    if (/^Fêmea/.test(nome) && /^plugue f[eê]mea/i.test(p.desc || '')) nome = 'Plugue ' + nome;   // como está na ficha
    if (cor) tec.push('Cor ' + cor.toLowerCase()); if (emb) tec.push(emb);
    return { tit: nome.charAt(0).toUpperCase() + nome.slice(1), tec: tec.join(' · '), linha: lin };
  }

  const frases = t => String(t || '').replace(/\s+/g, ' ').match(/[^.!?]+(?:\.(?=\d)[^.!?]*)*[.!?]?/g)?.map(s => s.trim()).filter(s => s.length > 8) || [];
  const LOGISTICA = /^(dimens|peso l|c[oó]digo de b|embalagem|linha\s*:|produto importado|a ser utilizada|n[uú]mero de fun|n[ºo°] de fun)/i;
  const TECNICO_FRACO = /^(grau de prote[cç][aã]o ip2|ip20|sem |concep|instala[cç][aã]o tipo|com dist[aâ]ncia|de embutir|fixa de|ipx0)/i;
  const FORTE = /(monobloco|facilit|prote[cç]|ip\d\d|uv|contato terra|bivolt|maci[cç]o|divis[oó]ria|dupla face|porcelana|lat[aã]o|incluso|flamab|rohs|desmont|separad|r[aá]pida)/i;

  function certificado(c) {
    if (!c || !c.url || !c.num) return null;
    const m = /(\d{2})\/(\d{2})\/(\d{4})/.exec(c.val || '');
    if (!m || new Date(+m[3], m[2] - 1, +m[1], 23, 59) < new Date()) return null;   // sem validade ou vencido: não se divulga
    return c.num;
  }

  function preparar(p, foto, mais, cert) {
    const linhas = String(p.carac || '').split('\n').map(l => l.replace(/^[•\-\s]+/, '').trim()).filter(Boolean);
    const num = certificado(cert);
    // frases sobre certificação só saem do registro de certificados, que tem validade
    const fDesc = frases(p.desc).filter(f => !/certific|T[ÜU]V|validade/i.test(f));
    const fAplic = frases(p.aplic);
    const peso = t => (TECNICO_FRACO.test(t) ? 3 : FORTE.test(t) ? 0 : /^(cor|tamanho)\s*:/i.test(t) ? 4 : /:/.test(t) ? 2 : 1);
    // ordem: pontos fortes, certificação, uso indicado e, por fim, dados técnicos
    const itens = linhas.filter(l => !LOGISTICA.test(l)).map((t, i) => ({ t, w: peso(t) * 100 + i }));
    if (num) itens.push({ t: `Certificação: INMETRO ${num}`, w: .5 });
    if (fAplic[0]) itens.push({ t: 'Indicado para: ' + fAplic[0].replace(/\.$/, ''), w: 99 });
    const dif = itens.sort((a, b) => a.w - b.w).map(x => x.t);
    fDesc.slice(1).filter(f => f.length <= 90).forEach(f => dif.push(f.replace(/\.$/, '')));
    if (dif.length < 2 && fDesc[0]) dif.push(fDesc[0].replace(/\.$/, ''));

    // especificações curtas, para os quadros de destaque
    const specs = [];
    for (const l of linhas) {
      const m = /^([^:]{3,28}):\s*(.{1,20})$/.exec(l);
      if (m && !LOGISTICA.test(l)) specs.push([m[1], m[2].charAt(0).toUpperCase() + m[2].slice(1)]);
    }
    const log = linhas.find(l => /^embalagem de transporte/i.test(l)) || '';
    const cx = (r, n) => { const m = r.exec(log); if (m) specs.push([n, m[1]]); };
    cx(/inner com (\d+ \S+)/i, 'Caixa inner'); cx(/master com (\d+ \S+)/i, 'Caixa master');

    // chamadas: frases do próprio banco; vêm antes as que falam de benefício
    const n = nomear(p), nome = n.tit + (n.linha ? ' ' + n.linha : ''), raiz = norm(n.tit).split(' ')[0];
    const venda = f => (/^ideal/i.test(f) ? 3 : 0) + (/resist|segur|pr[aá]tic|r[aá]pid|agiliz|facilit|organiz|proteg|acabamento|multiplica|garant|sem (precisar|quebrar)|compact/i.test(f) ? 2 : 0)
      - (/^(as? tomadas?|usado|mecanismo|base para)/i.test(f) ? 1 : /^segue o/i.test(f) ? 3 : 0) - (/^vendido|pe[cç]a do item/i.test(f) ? 6 : 0) - (norm(f).startsWith(raiz) ? 3 : 0) - (f.length > 105 ? 1 : 0);   // repetir o nome não vende
    const chamadas = [...fDesc.slice(1), ...fAplic.filter(f => /^(ideal|para)\b/i.test(f)), ...fDesc.slice(0, 1)].map(f => f.replace(/^Função:\s*(.)/, (_, l) => l.toUpperCase())).filter(f => f.length <= 130).map((f, i) => ({ f, v: venda(f) * 10 - i })).sort((x, y) => y.v - x.v).map(x => x.f);
    return {
      c: p.c, nomeBanco: p.n, nome, tit: n.tit, tec: n.tec, selo: n.linha ? 'Linha ' + n.linha : p.familia || '', linha: p.linha || '', familia: p.familia || '', categoria: p.categoria || '',
      desc: fDesc.join(' ') || p.desc || '', chamadas: chamadas.length ? chamadas : [nome], dif: [...new Set(dif)], specs,
      fotos: [foto, ...mais].filter(Boolean).filter((u, i, a) => a.findIndex(x => driveId(x) === driveId(u)) === i),
      _c: norm(p.c), _n: norm(p.n + ' ' + nome + ' ' + n.tec), _b: norm([p.c, p.n, nome, n.tec, p.linha, p.familia, p.categoria].join(' '))
    };
  }

  function montar(D) {
    const foto = new Map((D.imagens || []).map(i => [i.c, i.url]));
    const cert = new Map((D.certificados || []).map(i => [i.c, i]));
    // mesma regra do banco: só produtos ativos e com foto oficial aparecem
    produtos = (D.produtos || [])
      .filter(p => !(p.situacao && /descontinu|inativ|fora de linha/i.test(p.situacao)) && (foto.get(p.c) || p.i))
      .map(p => preparar(p, foto.get(p.c) || p.i, (D.imgMais || {})[p.c] || [], cert.get(p.c)));
    porCodigo = new Map(produtos.map(p => [p.c, p]));
  }

  function buscar(q, linha) {
    const ts = norm(q).split(/\s+/).filter(Boolean), q1 = ts.join(' ');
    const out = [];
    for (const p of produtos) {
      if (linha && (p.linha || p.familia) !== linha) continue;
      if (!ts.every(t => p._b.includes(t))) continue;
      out.push([p._c === q1 ? 0 : q1 && p._c.startsWith(q1) ? 1 : ts.every(t => p._n.includes(t)) ? 2 : 3, p]);
    }
    return out.sort((a, b) => a[0] - b[0]).map(x => x[1]);
  }

  const grupos = () => {
    const m = new Map();
    for (const p of produtos) { const k = p.linha || p.familia; if (k) m.set(k, (m.get(k) || 0) + 1); }
    return [...m].sort((a, b) => b[1] - a[1]).map(x => x[0]);
  };

  /* Foto oficial pronta para o canvas: recorta as sobras transparentes e mede a luminosidade,
     para o template escolher um fundo que dê contraste. */
  const fotos = new Map();
  function carregarImg(src) {
    return new Promise((ok, erro) => {
      const im = new Image(); im.crossOrigin = 'anonymous'; im.referrerPolicy = 'no-referrer';
      im.onload = () => ok(im); im.onerror = () => erro(new Error('foto')); im.src = src;
    });
  }
  function foto(url) {
    if (!fotos.has(url)) {
      const pr = (async () => {
        let im;
        try { im = await carregarImg(fotoUrl(url, CONFIG.FOTO_PX)); }
        catch { await new Promise(r => setTimeout(r, 900)); im = await carregarImg(fotoUrl(url, 1200)); }
        const k = Math.min(1, 240 / Math.max(im.naturalWidth, im.naturalHeight));
        const w = Math.max(1, Math.round(im.naturalWidth * k)), h = Math.max(1, Math.round(im.naturalHeight * k));
        const c = document.createElement('canvas'); c.width = w; c.height = h;
        const x = c.getContext('2d', { willReadFrequently: true }); x.drawImage(im, 0, 0, w, h);
        const d = x.getImageData(0, 0, w, h).data;
        let x0 = w, y0 = h, x1 = 0, y1 = 0, lum = 0, n = 0, pretos = 0;
        for (let y = 0; y < h; y++) for (let i = 0; i < w; i++) {
          const o = (y * w + i) * 4; if (d[o + 3] < 24) continue;
          if (i < x0) x0 = i; if (i > x1) x1 = i; if (y < y0) y0 = y; if (y > y1) y1 = y;
          const l = .3 * d[o] + .59 * d[o + 1] + .11 * d[o + 2]; lum += l; n++; if (l < 55) pretos++;
        }
        const cantos = [3, (w - 1) * 4 + 3, (h - 1) * w * 4 + 3, (h * w - 1) * 4 + 3];
        const opaca = cantos.every(o => d[o] > 250);
        return { im, sx: x0 / k, sy: y0 / k, sw: (x1 - x0 + 1) / k, sh: (y1 - y0 + 1) / k, escura: opaca || lum / n < 95, mista: !opaca && lum / n >= 95 && pretos / n > .13, opaca };
      })();
      pr.catch(() => fotos.delete(url));
      fotos.set(url, pr);
      if (fotos.size > 12) fotos.delete(fotos.keys().next().value);
    }
    return fotos.get(url);
  }

  /* Miniatura leve. O Google troca a transparência de algumas fotos por preto quando reduz muito;
     nesses casos (canto preto e opaco) usa-se uma versão maior, que vem correta. */
  const pix = document.createElement('canvas').getContext('2d', { willReadFrequently: true });
  function mini(url, alt = '') {
    const im = new Image(); im.crossOrigin = 'anonymous'; im.referrerPolicy = 'no-referrer'; im.loading = 'lazy'; im.decoding = 'async'; im.alt = alt;
    im.onload = () => {
      im.onload = null; pix.canvas.width = pix.canvas.height = 1; pix.drawImage(im, 1, 1, 1, 1, 0, 0, 1, 1);
      const [r, g, b, a] = pix.getImageData(0, 0, 1, 1).data; if (a > 250 && r + g + b < 12) im.src = fotoUrl(url, 800);
    };
    im.src = fotoUrl(url, CONFIG.MINI_PX); return im;
  }

  return { montar, mini, frases, buscar, grupos, foto, fotoUrl, get: c => porCodigo.get(c), todos: () => produtos };
})();

/* ---------- motor das artes e modelos ----------
   Para criar um novo template, acrescente um item em TEMPLATES: {id, nome, resumo, campos, desenhar(a)}.
   A interface, a prévia, a exportação e o histórico passam a incluí-lo sozinhos. */
const COR = { verde: '#009E3E', verde2: '#007A30', escuro: '#062816', escuro2: '#0A3A20', lima: '#B2DE26', branco: '#FFFFFF' };
const FONTE = 'Montserrat, "Segoe UI", Arial, sans-serif';
const FORMATOS = [
  { id: '1080x1350', nome: 'Vertical', uso: 'WhatsApp e feed', w: 1080, h: 1350, topo: 64, base: 0 },
  { id: '1080x1080', nome: 'Quadrado', uso: 'Feed', w: 1080, h: 1080, topo: 52, base: 0 },
  // no Stories, o Instagram cobre o topo e a base com a própria interface
  { id: '1080x1920', nome: 'Stories', uso: 'Status e Stories', w: 1080, h: 1920, topo: 180, base: 120 },
];
const M = 72; // margem lateral de segurança

const ICONES = {
  raio: 'M13 2 4 14h7l-1 8 9-12h-7z',
  escudo: 'M12 2 4 5v6c0 5 3.4 9 8 11 4.600-2 8-6 8-11V5zM8.500 12l2.500 2.500 4.500-5',
  regua: 'M3 8h18v8H3zM7 8v3M11 8v4M15 8v3M19 8v4',
  tomada: 'M7 6h10l4 6-4 6H7l-4-6zM8 12h.01M12 10.500h.01M16 12h.01',
  gota: 'M12 3c4 5 6 7.500 6 11a6 6 0 0 1-12 0c0-3.500 2-6 6-11z',
  chave: 'M14.500 6.500a4.500 4.500 0 0 1 5.500-3l-3 3 1.500 2 3-2.500a4.500 4.500 0 0 1-6.500 5L7 19a2.100 2.100 0 0 1-3-3l8-8a4.500 4.500 0 0 1 2.500-1.500z',
  cabo: 'M8 3v5M14 3v5M6 8h10v3a5 5 0 0 1-10 0zM11 16v2a3 3 0 0 0 6 0v-1a2 2 0 0 1 4 0v4',
  termo: 'M10 14V5a2 2 0 0 1 4 0v9a4 4 0 1 1-4 0zM12 9v8',
  casa: 'M3 11 12 4l9 7M6 9.500V20h12V9.500M10 20v-5h4v5',
  caixa: 'M3 7.500 12 3l9 4.500v9L12 21l-9-4.500zM3 7.500l9 4.500 9-4.500M12 12v9',
  check: 'M4 12.500 9.500 18 20 6.500',
  fone: 'M12 3a9 9 0 0 0-7.800 13.500L3 21l4.600-1.200A9 9 0 1 0 12 3zM8.500 8c0 4 3.500 7.500 7.500 7.500l1-2-2.500-1.200-1 1c-1.300-.6-2.200-1.500-2.800-2.800l1-1L10.500 7z',
};
const ICONE_DE = [
  [/certific|prote|ip\d|segur|terra|flamab|rohs/i, 'escudo'], [/indicad|resid|ambiente|casa/i, 'casa'], [/cabo|fio|vias/i, 'cabo'],
  [/tomada|pino|plugue|2p|usb/i, 'tomada'], [/tens|corrente|pot[eê]n|bivolt|volt/i, 'raio'], [/temper|uv/i, 'termo'],
  [/tamanho|compr|medida|dimens|[aâ]ngulo/i, 'regua'], [/cor\b|cor:/i, 'gota'], [/instal|embutir|sobrep|fixa|borne|mont|parafuso|suporte|monobloco/i, 'chave'],
  [/caixa|pacote|material|termopl/i, 'caixa'],
];
const iconeDe = t => (ICONE_DE.find(x => x[0].test(t)) || [0, 'check'])[1];

/* ---------- ferramentas de desenho ---------- */
class Arte {
  constructor(ctx, formato, dados) {
    Object.assign(this, { x: ctx, W: formato.w, H: formato.h, topo: formato.topo, base: formato.base, id: formato.id, d: dados });
    ctx.textBaseline = 'alphabetic';
  }
  fonte(peso, px) { this.x.font = `${peso} ${px}px ${FONTE}`; }
  linhas(t, larg) {
    if (String(t).includes('\n')) return String(t).split('\n').flatMap(s => this.linhas(s, larg));
    const out = []; let l = '';
    // número e unidade (ou a palavra que ele conta) nunca se separam
    const s = String(t).replace(/(^|[\s(])(\d[\d,./+x]*) (?=[A-Za-zÀ-ú°])/g, '$1$2\u00a0').replace(/\b(NBR|TÜV|INMETRO) (?=\S)/g, '$1\u00a0').replace(/ (?=\S{1,2}$)/, '\u00a0').replace(/ (·) /g, '\u00a0$1 ');
    for (const w of s.split(/[ \t]+/).filter(Boolean)) {
      const n = l ? l + ' ' + w : w;
      if (l && this.x.measureText(n).width > larg) { out.push(l); l = w; } else l = n;
    }
    if (l) out.push(l); return out;
  }
  /* Maior corpo em que o texto cabe na caixa. Se nem no mínimo couber, corta com reticências. */
  caber(t, { larg, alt = 1e9, max, min = 20, peso = 500, entre = 1.2, nl = 9, eq = false }) {
    for (let px = max; ; px -= 2) {
      this.fonte(peso, px);
      const ls = this.linhas(t, larg), cabe = ls.length <= nl && ls.length * px * entre <= alt && ls.every(l => this.x.measureText(l).width <= larg);
      if (cabe || px <= min) {
        const n = Math.max(1, Math.min(nl, Math.floor(alt / (px * entre))));
        if (ls.length > n) {
          ls.length = n; let u = ls[n - 1];
          while (u && this.x.measureText(u + '…').width > larg) u = u.slice(0, -1);
          ls[n - 1] = u.replace(/[\s,;:(+–-]+$/, '') + '…';
        }
        if (eq && cabe && ls.length > 1) {   // equilibra as linhas do título
          let a = larg * .4, b = larg;
          while (b - a > 4) { const m = (a + b) / 2, t2 = this.linhas(t, m); t2.length <= ls.length && t2.every(l => this.x.measureText(l).width <= m) ? b = m : a = m; }
          ls.splice(0, 9, ...this.linhas(t, b));
        }
        return { ls, px, peso, entre, h: ls.length * px * entre };
      }
    }
  }
  /* Texto corrido: se não couber, tira frases inteiras do fim em vez de cortar no meio. */
  paragrafo(t, op) {
    const fs = Banco.frases(t), cabe = s => { const b = this.caber(s, op); return b.ls.at(-1)?.endsWith('…') ? null : b; };
    for (let n = fs.length; n > 0; n--) { const b = cabe(fs.slice(0, n).join(' ')); if (b) return b; }
    for (const f of fs) for (let s = f; ; ) {   // depois, orações do fim (sempre em uma vírgula)
      const b = cabe(s); if (b) return b;
      const i = s.lastIndexOf(', '); if (i < 15) break; s = s.slice(0, i) + (/[.!?]$/.test(f) ? '.' : '');
    }
    return this.caber(t, op);
  }
  /* Desenha um bloco medido por caber(); y é o topo. Devolve a base. */
  bloco(b, x, y, cor, alinh = 'left') {
    this.fonte(b.peso, b.px); this.x.fillStyle = cor; this.x.textAlign = alinh;
    b.ls.forEach((l, i) => this.x.fillText(l, x, y + i * b.px * b.entre + b.px * (.36 + b.entre / 2)));
    this.x.textAlign = 'left'; return y + b.h;
  }
  ret(x, y, w, h, r, cor) { this.x.beginPath(); this.x.roundRect(x, y, w, h, r); this.x.fillStyle = cor; this.x.fill(); }
  icone(n, x, y, t, cor, esp = 2) {
    const c = this.x; c.save(); c.translate(x, y); c.scale(t / 24, t / 24);
    c.strokeStyle = cor; c.lineWidth = esp; c.lineCap = c.lineJoin = 'round'; c.stroke(new Path2D(ICONES[n])); c.restore();
  }
  /* Verde ILUMI com luz central e malha fina, como nos materiais impressos. */
  fundo(cor, luz, lx, ly, raio) {
    const c = this.x; c.fillStyle = cor; c.fillRect(0, 0, this.W, this.H);
    const g = c.createRadialGradient(lx, ly, 0, lx, ly, raio); g.addColorStop(0, luz); g.addColorStop(1, luz + '00');
    c.fillStyle = g; c.fillRect(0, 0, this.W, this.H);
    c.strokeStyle = 'rgba(255,255,255,.045)'; c.lineWidth = 1; c.beginPath();
    for (let i = 36.5; i < this.W; i += 36) { c.moveTo(i, 0); c.lineTo(i, this.H); }
    for (let i = 36.5; i < this.H; i += 36) { c.moveTo(0, i); c.lineTo(this.W, i); }
    c.stroke();
  }
  /* Logotipo oficial, sempre na proporção original. */
  logo(x, y, w, alinh = 'left') {
    const im = this.d.logo; if (!im) return 0; const h = w * im.naturalHeight / im.naturalWidth;
    this.x.drawImage(im, alinh === 'center' ? x - w / 2 : alinh === 'right' ? x - w : x, y, w, h); return h;
  }
  /* Foto oficial apoiada em uma linha de base comum, com sombra de contato: todos os produtos
     ficam alinhados do mesmo jeito, qualquer que seja a proporção da foto. */
  produto(x, y, w, h, { max = 1.5 } = {}) {
    const f = this.d.foto, c = this.x, cx = x + w / 2;
    if (!f) {
      this.fonte(600, 26); c.fillStyle = 'rgba(255,255,255,.7)'; c.textAlign = 'center';
      c.fillText(this.d.fotoErro ? 'Foto indisponível' : 'Carregando foto oficial…', cx, y + h * .6); c.textAlign = 'left'; return;
    }
    const k = Math.min(w / f.sw, h / f.sh, max), dw = f.sw * k, dh = f.sh * k, e = this.esc();
    const piso = y + h - Math.max(0, h - dh) * .42;   // peças baixas sobem para perto do centro
    if (!f.opaca) {
      c.save(); c.translate(cx, piso - 2); c.scale(1, .09);
      const r = dw * .56, g = c.createRadialGradient(0, 0, r * .15, 0, 0, r); g.addColorStop(0, `rgba(0,14,6,${f.escura ? .3 : .55})`); g.addColorStop(1, 'rgba(0,14,6,0)');
      c.fillStyle = g; c.beginPath(); c.arc(0, 0, r, 0, 7); c.fill(); c.restore();
    }
    c.save();
    if (!f.opaca) { c.shadowColor = 'rgba(0,14,6,.38)'; c.shadowBlur = 34 * e; c.shadowOffsetY = 14 * e; }
    if (f.opaca) { c.beginPath(); c.roundRect(cx - dw / 2, piso - dh, dw, dh, 28); c.clip(); }
    c.imageSmoothingQuality = 'high'; c.drawImage(f.im, f.sx, f.sy, f.sw, f.sh, cx - dw / 2, piso - dh, dw, dh); c.restore();
  }
  /* Placa de cantos chanfrados, a forma base das artes. c = corte de cada canto [se, sd, id, ie]. */
  placa(x, y, w, h, cor, c = [0, 60, 0, 60], r = 22) {
    const k = this.x, [a, b, d, e] = c, ps = [[x + a, y], [x + w - b, y], [x + w, y + b], [x + w, y + h - d], [x + w - d, y + h], [x + e, y + h], [x, y + h - e], [x, y + a]]
      .filter((p, i, l) => i === 0 || p[0] !== l[i - 1][0] || p[1] !== l[i - 1][1]);
    if (!a) ps.pop(); const n = ps.length, m = (p, q) => [(p[0] + q[0]) / 2, (p[1] + q[1]) / 2];
    k.beginPath(); k.moveTo(...m(ps[n - 1], ps[0]));
    ps.forEach((p, i) => { const q = ps[(i + 1) % n], o = ps[(i + n - 1) % n]; k.arcTo(...p, ...m(p, q), Math.min(r, Math.hypot(p[0] - q[0], p[1] - q[1]) / 2.2, Math.hypot(p[0] - o[0], p[1] - o[1]) / 2.2)); });
    k.closePath(); k.fillStyle = cor; k.fill();
  }
  /* Produto escuro (ou preto e branco) pede palco lima; os claros ficam no verde ILUMI. */
  get escuro() { const f = this.d.foto; return !!(f && (f.escura || f.mista)); }
  grad(y, h, a, b) { const g = this.x.createLinearGradient(0, y, 0, y + h); g.addColorStop(0, a); g.addColorStop(1, b); return g; }
  /* A própria foto oficial, desfocada, nas bordas: dá profundidade. O desfoque é feito por redução,
     porque o filtro do canvas não existe no Safari do iPhone. */
  borrao(cx, cy, tam, ang) {
    const f = this.d.foto, c = this.x; if (!f || f.opaca) return;
    if (!f.borrao) {
      const tela = n => { const k = document.createElement('canvas'); k.width = k.height = n; const z = k.getContext('2d'); z.imageSmoothingQuality = 'high'; return [k, z]; };
      const m = 250 / Math.max(f.sw, f.sh); let [k, z] = tela(320); z.drawImage(f.im, f.sx, f.sy, f.sw, f.sh, 160 - f.sw * m / 2, 160 - f.sh * m / 2, f.sw * m, f.sh * m);
      for (const n of [160, 80, 40, 80, 160, 320]) { const [k2, z2] = tela(n); z2.drawImage(k, 0, 0, n, n); k = k2; } f.borrao = k;
    }
    c.save(); c.translate(cx, cy); c.rotate(ang); c.drawImage(f.borrao, -tam * .64, -tam * .64, tam * 1.28, tam * 1.28); c.restore();
  }
  /* Dado principal do produto, lido dos dados técnicos, para o selo. */
  dado() {
    const ps = String(this.d.e.sub || '').split(' · ').map(s => s.trim()).filter(Boolean), so = v => v.replace(/,0$/, '');
    for (const [re, f] of [[/^([\d,]+) mm$/, m => [so(m[1]), 'MM']], [/^([\d,]+) m$/, m => [so(m[1]), so(m[1]) === '1' ? 'METRO' : 'METROS']], [/^([\d,]+) A$/, m => [m[1], 'AMPERES']],
      [/^(\d+[º°"])$/, m => [m[1], '']], [/^Bivolt$/i, () => ['BIVOLT', '']], [/^(\d+) W$/, m => [m[1], 'WATTS']], [/^(\d+x\d+)$/, m => [m[1], '']]])
      for (const s of ps) { const m = re.exec(s); if (m) return { v: f(m), resto: ps.filter(x => x !== s), ps }; }
    return { v: null, resto: ps, ps };
  }
  selo([v, u], cx, cy, r, fundo = COR.branco, cor = COR.escuro) {
    const c = this.x, n = 18; c.save(); c.shadowColor = 'rgba(0,14,6,.28)'; c.shadowBlur = 22 * this.esc(); c.shadowOffsetY = 8 * this.esc();
    c.beginPath(); for (let i = 0; i < n * 2; i++) { const a = i * Math.PI / n, k = i % 2 ? r * .88 : r; c.lineTo(cx + Math.cos(a) * k, cy + Math.sin(a) * k); }
    c.closePath(); c.lineJoin = 'round'; c.fillStyle = fundo; c.fill(); c.restore();
    const b = this.caber(v, { larg: r * 1.42, max: r * .82, min: 18, peso: 900, nl: 1, entre: 1 }), s = u && this.caber(u, { larg: r * 1.3, max: r * .27, min: 14, peso: 800, nl: 1, entre: 1 });
    const hv = b.px * .72, ht = hv + (s ? s.px * .72 + r * .14 : 0), y = this.texto(b, cx, cy - ht / 2, cor, 'center'); if (s) this.texto(s, cx, y + r * .14, cor, 'center');
  }
  /* Lista com pontos ligados por um fio. Devolve a base. */
  pontos(its, x, y, larg, px, cor, bola) {
    const c = this.x, bs = its.map(t => this.caber(t, { larg: larg - 34, max: px, min: 19, peso: 700, nl: 2, entre: 1.15 })), ys = []; let yy = y;
    for (const b of bs) { ys.push(yy + b.px * .575); yy = this.bloco(b, x + 34, yy, cor) + px * .55; }
    c.fillStyle = bola; if (ys.length > 1) c.fillRect(x + 7, ys[0], 2, ys.at(-1) - ys[0]); ys.forEach(v => { c.beginPath(); c.arc(x + 8, v, 8, 0, 7); c.fill(); }); return yy - px * .55;
  }
  esc() { return this.x.getTransform().a; } // a sombra do canvas não acompanha a escala da prévia
  pilula(t, x, y, { px = 24, fundo = COR.escuro, cor = COR.lima, peso = 800, alinh = 'left', h = px * 2.1, larg = 1e9 } = {}) {
    const b = this.caber(t, { larg: larg - px * 2, max: px, min: 16, peso, nl: 1 });
    const w = this.x.measureText(b.ls[0]).width + px * 2, x0 = alinh === 'right' ? x - w : alinh === 'center' ? x - w / 2 : x;
    this.ret(x0, y, w, h, h / 2, fundo); this.bloco(b, x0 + w / 2, y + (h - b.h) / 2, cor, 'center'); return { x: x0, w, h };
  }
  cta(t, x, y, w, h, px, { fundo = COR.lima, cor = COR.escuro } = {}) {
    this.ret(x, y, w, h, Math.min(h / 2, 46), fundo);
    const b = this.caber(t, { larg: w - 64, alt: h - 16, max: px, min: 20, peso: 800, nl: 2, entre: 1.12 });
    this.bloco(b, x + w / 2, y + (h - b.h) / 2, cor, 'center'); this.d.zonas.push({ x, y, w, h });
  }
  /* Preço ou condição: só existe se o representante escrever. Desenha acima de "fim" e devolve o novo limite. */
  preco(x, fim, w, vao, { fundo = COR.lima, cor = COR.escuro } = {}) {
    const { preco, extra } = this.d.e; if (!preco && !extra) return fim;
    const h = this.id === '1080x1080' ? 100 : this.st ? 140 : 116, y = fim - h, m = 36; this.placa(x, y, w, h, fundo, [0, 30, 0, 30], 18);
    if (preco && extra) {
      const wp = (w - 2 * m) * .6, p = this.caber(preco, { larg: wp - 24, max: this.st ? 60 : 52, min: 24, peso: 900, nl: 1 }), e = this.caber(extra, { larg: w - 2 * m - wp - 28, alt: h - 20, max: this.st ? 32 : 26, min: 18, peso: 700, nl: 3, entre: 1.2 });
      this.bloco(p, x + m, y + (h - p.h) / 2, cor); this.x.globalAlpha = .35; this.x.fillStyle = cor; this.x.fillRect(x + m + wp, y + 24, 2, h - 48); this.x.globalAlpha = 1; this.bloco(e, x + m + wp + 28, y + (h - e.h) / 2, cor);
    } else { const b = this.caber(preco || extra, { larg: w - 2 * m, alt: h - 16, max: preco ? 56 : 34, min: 20, peso: preco ? 900 : 700, nl: 2, entre: 1.1 }); this.bloco(b, x + w / 2, y + (h - b.h) / 2, cor, 'center'); }
    return y - vao;
  }
  /* Cabeçalho igual em todos os modelos: logotipo à esquerda, código à direita. Devolve a base. */
  topoArte(q, ref = {}) {
    const lh = this.logo(M, this.topo, q ? 190 : this.st ? 250 : 220), px = q ? 22 : this.st ? 28 : 24;
    this.pilula('Código ' + this.d.p.c, this.W - M, this.topo + (lh - px * 2) / 2, { alinh: 'right', px, h: px * 2, ...ref }); return this.topo + lh;
  }
  /* Bloco de texto com altura óptica: y é o topo das letras, devolve a base delas (sem a entrelinha). */
  texto(b, x, y, cor, alinh) { const s = b.px * (b.entre - .72) / 2; this.bloco(b, x, y - s, cor, alinh); return y + b.h - 2 * s; }
  /* Título: duas linhas sempre que couber em corpo grande; três só para nomes longos. */
  titulo(op) {
    const t = caixaAlta(this.d.e.nome), b = this.caber(t, { ...op, min: Math.round(op.max * (this.st ? .56 : .64)), nl: 2, eq: true, peso: 900, entre: 1.03 });
    return b.ls.length <= 2 && !b.ls.at(-1).endsWith('…') && b.ls.every(l => (this.fonte(900, b.px), this.x.measureText(l).width <= op.larg)) ? b : this.caber(t, { ...op, nl: 3, eq: true, peso: 900, entre: 1.03 });
  }
  /* Título em duas cores: a primeira linha e o restante. Devolve a base. */
  duas(b, x, y, c1, c2) { const n = b.ls.length, p = { ...b, ls: [b.ls[0]], h: b.px * b.entre }; if (n < 2) return this.texto(p, x, y, c2);
    this.texto(p, x, y, c1); return this.texto({ ...b, ls: b.ls.slice(1), h: b.px * b.entre * (n - 1) }, x, y + b.px * b.entre, c2); }
  linha(t, x, y, cor, px = 26) {
    const c = this.x; c.save(); if ('letterSpacing' in c) c.letterSpacing = '2px';
    const b = this.caber(String(t).toUpperCase(), { larg: this.W - 2 * M, max: px, min: 18, peso: 800, nl: 1 }); const f = this.texto(b, x, y, cor); c.restore(); return f;
  }
  /* Borda de papel rasgado: preenche de y até o fim da arte. */
  rasgo(y, cor, s) {
    const c = this.x; c.beginPath(); c.moveTo(0, this.H); let n = s;
    for (let i = 0; i <= this.W; i += 12) { n = (n * 16807) % 2147483647; c.lineTo(i, y + Math.sin(i / 97 + s) * 5 + Math.sin(i / 31 + s * 2) * 2.500 + (n / 2147483647 - .5) * 6); }
    c.lineTo(this.W, this.H); c.fillStyle = cor; c.fill();
  }
  /* Rodapé com borda de papel rasgado e o contato. Ocupa a largura toda; o conteúdo respeita a área segura. Devolve o topo. */
  get st() { return this.id === '1080x1920'; }
  get hRodape() { return this.st ? (this.d.qr ? 350 : 372) : this.d.qr ? 262 : 196; }
  contato(fundo = COR.escuro) {
    const r = this.d.rep, c = this.x, q = this.d.qr, k = this.st ? 1.25 : 1, h = this.hRodape, y = this.H - this.base - h, fim = this.W - M;
    this.rasgo(y - 9, 'rgba(150,235,120,.38)', 7); this.rasgo(y, fundo, 7);
    c.globalAlpha = !r.nome || !r.fone ? .6 : 1;
    const bf = this.caber(r.fone || '(00) 00000-0000', { larg: 380 * k, max: 38 * k, min: 24, peso: 900, nl: 1 }), bc = this.caber('SOLICITE SEU ORÇAMENTO', { larg: 330 * k, max: 20 * k, min: 16, peso: 800, nl: 1 }); this.fonte(900, bf.px);
    const hp = (q ? 92 : 108) * k, ic = hp * .5, wt = this.x.measureText(bf.ls[0]).width; this.fonte(800, bc.px); const wp = Math.max(wt, this.x.measureText(bc.ls[0]).width) + ic + 74, lq = q ? 196 * k : 0;
    const pil = (x, yy) => {   // botão de orçamento com o WhatsApp dentro
      this.ret(x, yy, wp, hp, 30, COR.lima); this.icone('fone', x + 28, yy + (hp - ic) / 2, ic, COR.escuro, 1.900);
      const tx = x + 28 + ic + 18, y0 = yy + (hp - bc.h - bf.h) / 2 + 1; this.bloco(bf, tx, this.bloco(bc, tx, y0, COR.escuro), COR.escuro); this.d.zonas.push({ x, y: yy, w: wp, h: hp });
    };
    if (this.st && !q) {   // Stories: nome e contatos na largura toda e um botão grande embaixo
      const L = fim - M, ha = 128, n1 = this.caber('Fale com seu representante ILUMI', { larg: L, max: 32, peso: 600, nl: 1 }), n2 = this.caber(r.nome || 'Seu nome aqui', { larg: L, max: 62, min: 34, peso: 800, nl: 1 });
      const inf = [r.email, r.insta && '@' + r.insta.replace(/^@/, ''), r.regiao].filter(Boolean), n3 = inf.length && this.caber(inf.join('  |  '), { larg: L, max: 30, min: 18, peso: 500, nl: 1 });
      let yy = y + 34; yy = this.bloco(n1, M, yy, COR.lima); yy = this.bloco(n2, M, yy, COR.branco) + 2; if (n3) this.bloco(n3, M, yy, COR.branco);
      const b1 = this.caber('SOLICITE SEU ORÇAMENTO', { larg: L * .42, max: 34, min: 20, peso: 800, nl: 2, entre: 1.1 }), b2 = this.caber(r.fone || '(00) 00000-0000', { larg: L * .46, max: 54, min: 28, peso: 900, nl: 1 }); this.fonte(900, b2.px);
      const w2 = this.x.measureText(b2.ls[0]).width, ya = y + h - ha; this.ret(M, ya, L, ha, 36, COR.lima); this.bloco(b1, M + 40, ya + (ha - b1.h) / 2, COR.escuro);
      this.bloco(b2, fim - 40 - w2, ya + (ha - b2.h) / 2, COR.escuro); this.icone('fone', fim - 40 - w2 - 78, ya + (ha - 60) / 2, 60, COR.escuro, 1.900); this.d.zonas.push({ x: M, y: ya, w: L, h: ha });
      c.globalAlpha = 1; return y - 14;
    }
    const larg = q ? fim - lq - 36 - M : fim - wp - 32 - M;
    const info = [r.email, r.insta && '@' + r.insta.replace(/^@/, ''), r.regiao].filter(Boolean);
    const l1 = this.caber('Fale com seu representante ILUMI', { larg, max: 25 * k, min: 18, peso: 600, nl: 1 });
    const l2 = this.caber(r.nome || 'Seu nome aqui', { larg, max: 42 * k, min: 28, peso: 800, nl: q ? 1 : 2, entre: 1.1 });
    let l3 = info.length && this.caber(info.join('  |  '), { larg, max: 24 * k, min: 20, peso: 500, nl: 1 });
    if (l3 && l3.ls[0].endsWith('…')) l3 = this.caber(info.length > 2 ? info[0] + '\n' + info.slice(1).join('  |  ') : info.join('\n'), { larg, max: 23 * k, min: 16, peso: 500, nl: 2, entre: 1.25 });
    const v = 14, ht = l1.h + l2.h + (l3 ? l3.h : 0) + 8 + (q ? hp + v : 0); let yy = y + 6 + (h - ht) / 2;
    yy = this.bloco(l1, M, yy, COR.lima) + 2; yy = this.bloco(l2, M, yy, COR.branco) + 4;
    if (q) { pil(M, yy + 2); yy += hp + v; } else pil(fim - wp, y + 6 + (h - hp) / 2);
    if (l3) this.bloco(l3, M, yy, COR.branco);
    c.globalAlpha = 1;
    if (q) {
      const x0 = fim - lq, y0 = y + 6 + (h - lq) / 2, n = q.getModuleCount(), t = Math.floor(lq / (n + 6)), mg = Math.round((lq - n * t) / 2), yr = Math.round(y0); this.ret(x0, yr, lq, lq, 20, '#fff'); c.fillStyle = COR.escuro;
      for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) if (q.isDark(i, j)) c.fillRect(x0 + mg + j * t, yr + mg + i * t, t, t);
      this.d.zonas.push({ x: x0, y: yr, w: lq, h: lq });
    }
    return y - 14;
  }
}

const caixaAlta = t => String(t).toUpperCase().replace(/(\d)(MM²|MM|M|KG|K)(?=\W|$)/g, (_, n, u) => n + ({ 'MM²': 'mm²', MM: 'mm', M: 'm', KG: 'kg', K: 'K' })[u]);

const TEMPLATES = [
  {
    id: 'destaque', nome: 'Destaque', resumo: 'Produto gigante, com selo', campos: ['chamada', 'sub'],
    desenhar(a) {
      const { W, H, d } = a, q = a.id === '1080x1080', st = a.st, esc = a.escuro, yc = H - a.base - a.hRodape, px = 40, py = a.topo - 22, ph = yc - 34 - py, pw = W - 2 * px, X = 84, L = W - 2 * X;
      const [c1, c2, ct, bola] = esc ? [COR.verde2, COR.escuro, COR.escuro, COR.verde2] : [COR.escuro, COR.branco, COR.branco, COR.lima];
      a.fundo(COR.escuro, '#0E5A30', W * .7, H * .45, W * .9);
      a.borrao(W * (st ? .49 : .53), st ? 70 : py - 14, q ? 230 : st ? 360 : 280, .5);
      // camadas: branco, lima (ou verde) e o painel
      a.placa(px + 190, py + 120, pw - 176, ph - 100, COR.branco, [0, 90, 54, 0]); a.placa(px, py, pw, ph, esc ? COR.verde : COR.lima, [0, 120, 90, 60]);
      a.placa(px + 14, py + 14, pw - 28, ph - 28, esc ? a.grad(py, ph, '#C4EC3C', '#9CCB14') : a.grad(py, ph, '#00AC45', '#007E31'), [0, 150, 60, 96]);
      a.borrao(-26, py + ph + 6, q ? 240 : st ? 380 : 320, -.6); a.borrao(W + 34, py + ph * .42, q ? 200 : st ? 290 : 250, .9);
      let y;
      if (esc) { a.placa(px + 14, py + 14, 292, q ? 92 : 104, COR.escuro, [0, 0, 40, 0]); a.logo(X, py + 14 + ((q ? 92 : 104) - 190 * (d.logo ? d.logo.naturalHeight / d.logo.naturalWidth : .25)) / 2, 190); y = py + 14 + (q ? 92 : 104); }
      else { y = a.topo + (q ? 12 : 22); y += a.logo(X, y, q ? 190 : st ? 240 : 214); }
      a.pilula('Código ' + d.p.c, W - X - 46, a.topo + (q ? 12 : 22), { alinh: 'right', px: q ? 22 : st ? 28 : 24, h: q ? 44 : st ? 56 : 48 });
      y = a.linha(d.p.selo, X, y + (q ? 30 : st ? 72 : 48), esc ? COR.verde2 : COR.escuro, q ? 24 : st ? 34 : 28) + (q ? 18 : st ? 30 : 24);
      y = a.duas(a.titulo({ larg: L, alt: q ? 170 : st ? 350 : 290, max: q ? 78 : st ? 116 : 104, min: 38 }), X, y, c1, c2) + (q ? 26 : st ? 56 : 40);
      const fim = a.preco(X, py + ph - (q ? 40 : 54), L, q ? 16 : 24, esc ? { fundo: COR.escuro, cor: COR.lima } : {}), f = d.foto, larga = f && f.sw / f.sh > 1.35, { v, resto, ps } = a.dado(), R = q ? 78 : st ? 124 : 98;
      if (larga) {   // peça larga: texto em cima, foto na largura toda
        if (d.e.chamada) y = a.texto(a.caber(d.e.chamada, { larg: L, max: q ? 27 : st ? 40 : 32, min: 24, peso: 600, nl: 3, eq: true, entre: 1.3 }), X, y, ct) + (q ? 18 : st ? 36 : 28);
        const sel = v && fim - y - 60 > R * 2.4, s = (sel ? resto : ps).join(' · '); if (s) y = a.texto(a.caber(s, { larg: L, max: q ? 24 : st ? 34 : 28, min: 19, peso: 800, nl: 1 }), X, y, ct) + 10;
        a.produto(X - 26, y + 14, L + 52, fim - y - 14, { max: 1.7 }); if (sel) a.selo(v, X + R - 10, y + R + 22, R); return a.contato();
      }
      const cw = L * .4, by = y; let yy = y;
      a.produto(X + cw + 8, by - (q ? 6 : 10), W - 34 - X - cw - 8, fim - by + (q ? 6 : 10), { max: st ? 2 : 1.7 });
      const rs = v ? Math.min(R, (fim - y) * .19) * 2 + 26 : 60;   // o selo tem lugar reservado
      const ch = (reserva, min) => a.caber(d.e.chamada, { larg: cw, alt: Math.max(120, fim - y - rs - reserva), max: q ? 27 : st ? 42 : 33, min, peso: 600, nl: 9, entre: 1.3 });
      let bc = d.e.chamada && ch(q ? 70 : st ? 190 : 100, 22); if (bc && bc.ls.at(-1).endsWith('…')) bc = ch(10, 18);   // sem espaço, a lista cede lugar à frase
      if (bc) yy = a.texto(bc, X, yy, ct) + (q ? 24 : st ? 52 : 36);
      const lp = q ? 24 : st ? 36 : 28, its = (v ? resto : ps).slice(0, Math.max(0, Math.floor((fim - yy - rs) / (lp * 1.75))));
      if (its.length) yy = a.pontos(its, X, yy, cw, lp, ct, bola) + (st ? 40 : 20);
      if (v) { const r = Math.min(R, (fim - yy) / 2); a.selo(v, X + 26 + r, Math.min(yy + r + (q ? 4 : 18), fim - r), r); }
      a.contato();
    },
  },
  {
    id: 'beneficios', nome: 'Diferenciais', resumo: 'Até três motivos para comprar', campos: ['chamada', 'dif', 'sub'],
    desenhar(a) {
      const { W, H, d } = a, q = a.id === '1080x1080', L = W - 2 * M, st = a.st, esc = a.escuro, yc = H - a.base - a.hRodape;
      a.fundo('#008A36', '#00B149', W * .3, H * .6, W * .9); a.borrao(W * (st ? .49 : .53), st ? 70 : a.topo - 30, q ? 220 : st ? 360 : 280, .6);
      let y = a.topoArte(q) + (q ? 32 : st ? 78 : 50);
      y = a.linha(d.p.selo, M, y, COR.escuro, q ? 24 : st ? 34 : 28) + (q ? 18 : st ? 30 : 24);
      y = a.duas(a.titulo({ larg: L, alt: q ? 140 : st ? 330 : 250, max: q ? 66 : st ? 108 : 88, min: 36 }), M, y, COR.escuro, COR.branco) + (q ? 24 : st ? 48 : 34);
      if (d.e.chamada) y = a.texto(a.caber(d.e.chamada, { larg: L, max: q ? 26 : st ? 39 : 31, min: 23, peso: 600, nl: 3, eq: true, entre: 1.3 }), M, y, COR.branco) + (q ? 30 : st ? 76 : 48);
      const fim = a.preco(M, yc - (q ? 34 : st ? 64 : 44), L, q ? 28 : st ? 48 : 40), its = d.e.dif.slice(0, 3), n = its.length, hh = fim - y;
      // palco do produto e, por cima, o painel dos diferenciais com a camada lima atrás
      const px = n ? 500 : M, pw = W - M - px + 16;
      a.placa(n ? 36 : M, y + hh * .12, n ? 520 : L, hh * .88, esc ? a.grad(y, hh, '#C4EC3C', '#9CCB14') : a.grad(y, hh, '#007A30', '#004F20'), [70, 0, 0, 40], 30);
      if (n) { a.placa(px + 34, y - 16, pw - 10, hh * .6, COR.lima, [0, 70, 0, 0], 30); a.placa(px - 16, y + hh * .5, pw * .6, hh * .5 + 16, esc ? COR.verde : COR.lima, [0, 0, 0, 60], 30); a.placa(px, y, pw, hh, a.grad(y, hh, '#0D4526', '#04190D'), [0, 56, 0, 56], 30); }
      const sb = d.e.sub ? (q ? 46 : st ? 72 : 54) : 0;
      a.produto(n ? 26 : M + 40, y - (q ? 6 : 14), n ? px + 16 - 26 : L - 80, hh - sb - (q ? 8 : 16), { max: 1.7 });
      if (sb) { const w = n ? px - 36 - 28 : L - 80, b = a.caber(d.e.sub, { larg: w - 50, alt: sb, max: q ? 22 : st ? 30 : 25, min: 17, peso: 800, nl: 2, entre: 1.12, eq: true }); a.bloco(b, (n ? 36 : M + 40) + w / 2 + (n ? 8 : 0), fim - sb - 6 + (sb - b.h) / 2, esc ? COR.escuro : COR.branco, 'center'); }
      const bx = px + 34, bw = pw - 64, bh = (hh - 24) / Math.max(1, n), ic = Math.min(q ? 72 : st ? 100 : 88, bh - 26), tx = bx + ic + 22, tw = bx + bw - tx;
      its.forEach((t, i) => {
        const yy = y + 12 + i * bh, c = a.x; if (i) { c.fillStyle = 'rgba(178,222,38,.32)'; c.fillRect(bx, yy, bw, 2); }
        c.beginPath(); c.arc(bx + ic / 2, yy + bh / 2, ic / 2 - 1.5, 0, 7); c.strokeStyle = COR.lima; c.lineWidth = 3; c.stroke(); a.icone(iconeDe(t), bx + ic * .24, yy + bh / 2 - ic * .26, ic * .52, COR.lima, 1.8);
        const inteiro = f => { const b = f(23); return b.ls.at(-1).endsWith('…') ? f(18) : b; }, m = /^([^:]{3,30}):\s*(.+)$/.exec(t);
        if (m) {
          const r = a.caber(m[1], { larg: tw, max: q ? 22 : st ? 29 : 25, min: 17, peso: 600, nl: 1 });
          const b = inteiro(min => a.paragrafo(m[2].charAt(0).toUpperCase() + m[2].slice(1), { larg: tw, alt: bh - r.h - 14, max: q ? 30 : st ? 40 : 34, min, peso: 800, entre: 1.16 }));
          a.bloco(b, tx, a.bloco(r, tx, yy + (bh - r.h - b.h) / 2, COR.lima), COR.branco);
        } else { const b = inteiro(min => a.caber(t, { larg: tw, alt: bh - 14, max: q ? 30 : st ? 40 : 34, min, peso: 800, entre: 1.16 })); a.bloco(b, tx, yy + (bh - b.h) / 2, COR.branco); }
      });
      a.contato();
    },
  },
  {
    id: 'comercial', nome: 'Oferta comercial', resumo: 'Ficha para enviar ao cliente', campos: ['impacto', 'desc', 'specs'],
    desenhar(a) {
      const { W, H, d } = a, q = a.id === '1080x1080', L = W - 2 * M, st = a.st, esc = a.escuro, yc = H - a.base - a.hRodape;
      a.fundo(COR.escuro, '#0C4A28', W * .25, H * .4, W * .95); a.borrao(W * (st ? .49 : .53), st ? 70 : a.topo - 30, q ? 220 : st ? 360 : 280, .6);
      let y = a.topoArte(q, { fundo: COR.verde, cor: COR.branco }) + (q ? 34 : st ? 84 : 54);
      const ti = d.e.impacto && a.caber(caixaAlta(d.e.impacto), { larg: L, alt: q ? 136 : st ? 250 : 220, max: q ? 66 : st ? 104 : 90, min: 36, peso: 900, nl: 2, eq: true, entre: 1.04 });
      if (ti) { const h = ti.ls.length; y = (h > 1 ? a.duas(ti, M, y, COR.branco, COR.lima) : a.texto(ti, M, y, COR.branco)) + (q ? 28 : st ? 76 : 44); }
      // faixa lima com as especificações, encostada no rodapé
      const sp = d.e.specs.slice(0, 3), hs = sp.length ? (q ? 146 : st ? 240 : 188) : 0; let fim = yc - (hs ? hs + 14 : 34);
      const fp = a.preco(M, fim - (q ? 26 : st ? 56 : 36), L, q ? 24 : st ? 44 : 34, { fundo: COR.branco }), hh = fp - y, tw = L * .46;
      // palco que sangra na direita, com o produto saindo dele
      const sx = M + L * .56, sy = y + hh * .06, sh = hh * .94;
      a.placa(sx - 22, sy + 40, W - sx + 60, sh - 20, esc ? COR.verde : COR.lima, [0, 0, 0, 80], 26); a.placa(sx, sy, W - sx + 60, sh, esc ? a.grad(sy, sh, '#C4EC3C', '#9CCB14') : a.grad(sy, sh, '#00AC45', '#007A30'), [90, 0, 0, 60], 26);
      a.produto(M + tw + 14, y - (q ? 6 : 14), W - 30 - M - tw - 14, hh - (q ? 6 : 10), { max: st ? 2 : 1.7 });
      const s = a.caber(d.p.selo, { larg: tw, max: q ? 23 : st ? 32 : 27, min: 18, peso: 700, nl: 1 }), nm = a.caber(d.e.nome, { larg: tw - 44, alt: hh * .46, max: q ? 38 : st ? 56 : 48, min: 25, peso: 900, nl: 5, entre: 1.1 }), hn = nm.h + (q ? 28 : 36);
      const pd = min => a.paragrafo(d.e.desc, { larg: tw, alt: hh - s.h - hn - 40, max: q ? 26 : st ? 36 : 31, min, peso: 500, entre: 1.36, nl: 14 });
      let ds = d.e.desc ? pd(q ? 22 : 26) : { ls: [], h: 0, px: 20, peso: 500, entre: 1 }; if (ds.ls.at(-1)?.endsWith('…')) ds = pd(19);
      if (ds.ls.at(-1)?.endsWith('…')) ds = { ls: [], h: 0, px: 20, peso: 500, entre: 1 };   // nunca corta no meio: o nome já identifica
      let yy = y + Math.max(0, (hh - s.h - hn - ds.h - 34) / 2); yy = a.bloco(s, M, yy, COR.lima) + 12;
      a.placa(M, yy, tw, hn, esc ? COR.verde : COR.lima, [0, 28, 0, 0], 16); a.bloco(nm, M + 22, yy + (hn - nm.h) / 2, esc ? COR.branco : COR.escuro); a.bloco(ds, M, yy + hn + 22, '#E4F1E8');
      if (hs) {
        a.rasgo(fim, COR.lima, 3); const w = L / sp.length;
        sp.forEach(([k, v], i) => {
          const x = M + i * w, ic = q ? 60 : st ? 84 : 76, by = fim + (hs - 6) / 2, c = a.x, tx = x + ic + 18, lw = w - ic - 46; if (i) { c.fillStyle = 'rgba(6,40,22,.28)'; c.fillRect(x - 14, by - hs * .28, 2, hs * .56); }
          c.beginPath(); c.arc(x + ic / 2, by, ic / 2, 0, 7); c.fillStyle = COR.escuro; c.fill(); a.icone(iconeDe(k), x + ic * .23, by - ic * .27, ic * .54, COR.lima, 1.9);
          const uma = (s, op, mn) => { const b = a.caber(s, { ...op, larg: lw, nl: 1, min: mn }); return a.x.measureText(b.ls[0]).width <= lw && !b.ls[0].endsWith('…') ? b : a.caber(s, { ...op, larg: lw, nl: 2 }); };
          const r = uma(k, { max: q ? 21 : st ? 27 : 23, min: 17, peso: 700, entre: 1.1 }, 20), b = uma(v, { max: q ? 36 : st ? 50 : 44, min: 19, peso: 900, entre: 1.05, alt: hs - r.h - 20 }, 30);
          a.bloco(b, tx, a.bloco(r, tx, by - (r.h + b.h) / 2, COR.verde2), COR.escuro);
        });
      }
      a.contato();
    },
  },
];

/* Desenha uma arte completa. larg menor que 1080 gera prévia; dados = {p, e, rep, foto, logo, qr}. */
function desenharArte(canvas, tplId, fmtId, dados, larg) {
  const f = FORMATOS.find(x => x.id === fmtId) || FORMATOS[0], t = TEMPLATES.find(x => x.id === tplId) || TEMPLATES[0], k = (larg || f.w) / f.w;
  canvas.width = Math.round(f.w * k); canvas.height = Math.round(f.h * k);
  const ctx = canvas.getContext('2d'); ctx.scale(k, k);
  const a = new Arte(ctx, f, { ...dados, zonas: [] }); t.desenhar(a); return a.d.zonas;
}

/* ---------- interface ---------- */
const $ = s => raiz.querySelector(s), $$ = s => [...raiz.querySelectorAll(s)];
const ler = (k, v) => { try { return JSON.parse(localStorage.getItem('ilumi-gerador-' + k)) ?? v; } catch { return v; } };
const gravar = (k, v) => { try { localStorage.setItem('ilumi-gerador-' + k, JSON.stringify(v)); return true; } catch { return false; } };
const el = (tag, props = {}, ...filhos) => { const e = Object.assign(document.createElement(tag), props); e.append(...filhos); return e; };

const IMPACTO = 'A SOLUÇÃO CERTA PARA SEU NEGÓCIO';
const EDIT = ['chamada', 'impacto', 'desc', 'preco', 'extra', 'nome', 'sub'];
let rep = ler('rep', { nome: '', fone: '', email: '', regiao: '', insta: '' });
let S = { tpl: 'destaque', fmt: '1080x1350', c: '', foto: 0, qr: false, e: null, ...ler('estado', {}) };
let logo = null, foto = null, fotoErro = false, linha = '', exemplo = false, limite = 30;
const celular = matchMedia('(max-width:959px)');
const abrir = id => { const d = $(id); if (!d.open) d.showModal(); d.scrollTop = 0; };

const digitos = t => String(t || '').replace(/\D/g, '').replace(/^55(?=\d{10,11}$)/, '');
const foneOk = () => /^\d{10,11}$/.test(digitos(rep.fone));
const produto = () => Banco.get(S.c);
const linkZap = p => `https://wa.me/55${digitos(rep.fone)}?text=${encodeURIComponent(`Olá! Vi o produto ${p.nome} (código ${p.c}) da ILUMI e quero um orçamento.`)}`;

const linkCurto = p => `https://wa.me/55${digitos(rep.fone)}?text=Cotar+produto+${encodeURIComponent(p.c)}`;   // QR Code e legenda

function avisar(t) {
  const a = $('#aviso'); a.textContent = t;
  if (a.showPopover) { try { a.hidePopover(); } catch {} a.showPopover(); } else a.style.display = 'block';
  clearTimeout(avisar.t); avisar.t = setTimeout(() => a.hidePopover ? a.hidePopover() : (a.style.display = 'none'), 3500);
}
const scripts = {};
const carregarJs = src => scripts[src] ||= new Promise((ok, no) => {
  const s = el('script', { src, onload: ok, onerror: () => { delete scripts[src]; no(new Error('rede')); } }); document.head.append(s);
});

/* ---------- composição ---------- */
const textosPadrao = p => ({ chamada: p.chamadas[0], impacto: IMPACTO, desc: p.desc, preco: '', extra: '', nome: p.tit, sub: p.tec, dif: p.dif.filter(t => t + '.' !== p.chamadas[0] && !/^(cor|tamanho)\s*:/i.test(t)).slice(0, 3), specs: p.specs.slice(0, 3) });
function qrAtual(p) {
  if (!S.qr || !foneOk() || !window.qrcode) return null;
  const q = qrcode(0, 'L'); q.addData(linkCurto(p)); q.make(); return q;
}
const dadosArte = p => ({ p, e: S.e, rep, foto, fotoErro, logo, qr: qrAtual(p) });

let pedido = 0;
function pintar() { cancelAnimationFrame(pedido); pedido = requestAnimationFrame(pintarJa); }
function pintarJa() {
  const p = produto(); if (!p) return; const d = dadosArte(p), larg = 1080 * Math.min(1, .5 * Math.max(1, devicePixelRatio));
  $$('#tpls button').forEach(b => { desenharArte(b.querySelector('canvas'), b.dataset.id, S.fmt, d, larg); b.setAttribute('aria-label', `Modelo ${TEMPLATES.find(t => t.id === b.dataset.id).nome}: ${S.e.nome}`); });
  desenharArte($('#mini'), S.tpl, S.fmt, d, 200); resumir();
}
/* resumo do que está em uso, ao lado de cada grupo fechado */
function resumir() {
  const n = q => q ? q + (q > 1 ? ' escolhidos' : ' escolhido') : 'Nenhum escolhido', v = (id, t) => $('#v-' + id).textContent = t;
  v('chamada', S.e.chamada || 'Sem chamada'); v('impacto', S.e.impacto || 'Sem chamada'); v('dif', n(S.e.dif.length)); v('specs', n(S.e.specs.length).replace(/escolhido/, 'escolhida').replace('Nenhum ', 'Nenhuma '));
}
async function carregarFoto() {
  const p = produto(); if (!p) return; const u = p.fotos[S.foto] || p.fotos[0], c = p.c;
  foto = null; fotoErro = false; pintar();
  try { const f = await Banco.foto(u); if (S.c === c && (produto().fotos[S.foto] || produto().fotos[0]) === u) { foto = f; pintar(); } }
  catch { if (S.c === c) { fotoErro = true; pintar(); avisar('Não foi possível carregar a foto oficial. Verifique a internet.'); } }
}
const salvarEstado = () => { if (!exemplo) gravar('estado', S); };   // o produto de exemplo não vira escolha do representante

/* ---------- telas ---------- */
function montarFixos() {
  $('#tpls').append(...TEMPLATES.map(t => {
    const b = el('button', { onclick: () => { S.tpl = t.id; atualizar(); centrar('smooth'); } }, el('canvas', { width: 540, height: 675 }), el('b', { textContent: t.nome }));
    b.dataset.id = t.id; return b;
  }));
  $('#nomes').append(...TEMPLATES.map(t => { const b = el('button', { textContent: t.nome, onclick: () => { S.tpl = t.id; atualizar(); centrar('smooth'); } }); b.dataset.id = t.id; return b; }));
  $('#fmts').append(...FORMATOS.map(f => {
    const b = el('button', { onclick: () => { S.fmt = f.id; atualizar(); centrar(); } }, el('i', { style: `aspect-ratio:${f.w}/${f.h}` }), f.nome); b.dataset.id = f.id; b.title = `${f.uso} (${f.w} × ${f.h})`; return b;
  }));
}
/* No celular os modelos ficam lado a lado: deslizar escolhe o que parou no centro. */
function centrar(behavior = 'instant') {
  if (!celular.matches) return; const c = $('#tpls'), b = c.querySelector(`[data-id=${S.tpl}]`);
  c.scrollTo({ left: b.offsetLeft - c.offsetLeft - (c.clientWidth - b.offsetWidth) / 2, behavior });
}
function aoDeslizar() {
  const r = $('#tpls').getBoundingClientRect(); if (!celular.matches || !S.e || !r.width) return; const meio = r.left + r.width / 2;
  const dist = b => { const q = b.getBoundingClientRect(); return Math.abs(q.left + q.width / 2 - meio); };
  const id = $$('#tpls button').sort((x, y) => dist(x) - dist(y))[0].dataset.id; if (id !== S.tpl) { S.tpl = id; atualizar(); }
}
function atualizar() {
  const f = FORMATOS.find(x => x.id === S.fmt); $('.palco').style.setProperty('--ar', f.w / f.h);
  $$('#tpls button, #nomes button').forEach(b => b.setAttribute('aria-pressed', b.dataset.id === S.tpl));
  $$('#fmts button').forEach(b => b.setAttribute('aria-pressed', b.dataset.id === S.fmt));
  const campos = TEMPLATES.find(t => t.id === S.tpl).campos;
  $$('[data-campo]').forEach(x => x.hidden = !campos.includes(x.dataset.campo));
  salvarEstado(); pintar();
}
function mostrarRep() {
  const ok = !!rep.nome && foneOk(); $('#abreDados').classList.toggle('falta', !ok); $('#abreDados span').textContent = ok ? rep.nome.split(' ')[0] : 'Seu contato'; $('#abreHist').hidden = !ler('historico', []).length;
}
function marcaveis(id, itens, chave, rotulo) {
  const caixa = $(id), igual = (a, b) => JSON.stringify(a) === JSON.stringify(b), limitar = () => caixa.querySelectorAll('input').forEach(i => i.disabled = !i.checked && S.e[chave].length >= 3);
  caixa.replaceChildren(...itens.map((t, n) => {
    const i = el('input', { type: 'checkbox', id: chave + n, checked: S.e[chave].some(x => igual(x, t)) });
    i.onchange = () => { S.e[chave] = i.checked ? [...S.e[chave], t] : S.e[chave].filter(x => !igual(x, t)); limitar(); salvarEstado(); pintar(); };
    return el('label', { className: 'op' }, i, el('span', { textContent: rotulo(t) }));
  }));
  if (!itens.length) caixa.append(el('p', { className: 'vazio', textContent: 'Este produto não tem esta informação no banco.' }));
  limitar();
}
function mostrarProduto() {
  const p = produto(); if (!p) return;
  EDIT.forEach(k => $('#' + k).value = S.e[k] ?? '');
  $('#nomeBanco').textContent = 'No banco: ' + p.nomeBanco;
  $('#sug').replaceChildren(...p.chamadas.slice(0, 4).filter(t => t !== S.e.chamada).map(t => el('button', { type: 'button', textContent: t, onclick: () => { S.e.chamada = t; mostrarProduto(); salvarEstado(); pintar(); } })));
  marcaveis('#dif', p.dif, 'dif', t => t); marcaveis('#specs', p.specs, 'specs', t => t.join(': '));
  $('#atual').replaceChildren(Banco.mini(p.fotos[0]), el('div', {}, el('b', { textContent: p.nome }), el('small', { textContent: exemplo ? 'Produto de exemplo' : ['Código ' + p.c, p.tec].filter(Boolean).join(' · ') })), el('em', { textContent: exemplo ? 'Escolher' : 'Trocar' }));
  $('#g-foto').hidden = p.fotos.length < 2; $('#v-foto').textContent = `${p.fotos.length} fotos disponíveis`;
  $('#fotos').replaceChildren(...(p.fotos.length > 1 ? p.fotos.map((u, i) => {
    const b = el('button', { onclick: () => { S.foto = i; mostrarProduto(); salvarEstado(); carregarFoto(); } }, Banco.mini(u, 'Foto ' + (i + 1)));
    b.setAttribute('aria-pressed', i === S.foto); return b;
  }) : []));
}
function procurar(focar = true) { $('#q').value = ''; limite = 30; montarGrupos(); listar(); abrir('#dlg-produto'); if (focar) $('#q').focus(); }
function listar() {
  const ach = Banco.buscar($('#q').value, linha);
  $('#conta').textContent = ach.length + (ach.length === 1 ? ' produto' : ' produtos');
  $('#res').replaceChildren(...ach.slice(0, limite).map(p => el('li', {}, el('button', { onclick: () => escolher(p.c) },
    Banco.mini(p.fotos[0]),
    el('span', {}, el('b', { textContent: p.nome }), el('small', { textContent: [p.c, p.tec].filter(Boolean).join(' · ') }))))));
  if (!ach.length) $('#res').append(el('li', { className: 'vazio', textContent: 'Nenhum produto com foto oficial encontrado. Tente o código ou outra palavra.' }));
  if (ach.length > limite) $('#res').append(el('li', {}, el('button', { className: 'link', textContent: 'Mostrar mais produtos', onclick: () => { limite += 60; listar(); } })));
}
function escolher(c) {
  const p = Banco.get(c); if (!p) return; exemplo = false;
  S = { ...S, c, foto: 0, e: { ...textosPadrao(p), preco: '', extra: '' } };
  mostrarProduto(); $('#dlg-produto').close(); salvarEstado(); carregarFoto(); geradorProduto(c);
}
function montarGrupos() {
  $('#grupos').replaceChildren(...['', ...Banco.grupos()].map(g => {
    const b = el('button', { textContent: g || 'Todos', onclick: () => { linha = g; limite = 30; montarGrupos(); listar(); } }); b.setAttribute('aria-pressed', g === linha); return b;
  }));
}
/* ---------- meus dados ---------- */
const CAMPOS_REP = ['nome', 'fone', 'email', 'regiao', 'insta'];
const preencherRep = () => CAMPOS_REP.forEach(k => $('#r-' + k).value = rep[k] || '');
function formatarFone(v) {
  const d = digitos(v).slice(0, 11); if (d.length < 3) return d;
  const r = d.slice(2), n = d.length > 10 ? 5 : 4; return `(${d.slice(0, 2)}) ${r.length > n ? r.slice(0, n) + '-' + r.slice(n) : r}`;
}
let voltarGerar = null;
$('#r-fone').addEventListener('input', e => { if (e.target.selectionStart === e.target.value.length) e.target.value = formatarFone(e.target.value); });
$('#dados').addEventListener('submit', e => {
  e.preventDefault();
  const n = Object.fromEntries(CAMPOS_REP.map(k => [k, $('#r-' + k).value.trim()])); n.fone = formatarFone(n.fone); n.insta = n.insta.replace(/^https?:\/\/(www\.)?instagram\.com\//i, '').replace(/[/@]/g, '');
  const erros = { nome: !n.nome, fone: !/^\d{10,11}$/.test(digitos(n.fone)) };
  for (const k in erros) { const c = $('#r-' + k).closest('.campo'); c.classList.toggle('erro', erros[k]); c.querySelector('.msg').hidden = !erros[k]; }
  const ruim = Object.keys(erros).find(k => erros[k]); if (ruim) return $('#r-' + ruim).focus();
  rep = n; avisar(gravar('rep', rep) ? 'Dados salvos.' : 'Dados em uso, mas este navegador não permite salvar.'); mostrarRep(); pintar();
  const f = voltarGerar; voltarGerar = null; $('#dlg-dados').close(); if (f) f();
});

/* ---------- gerar, baixar e compartilhar ---------- */
const blobDe = (cv, tipo) => new Promise((ok, no) => cv.toBlob(b => b ? ok(b) : no(new Error('imagem')), tipo, .93));
const arquivo = (p, tpl, ext) => `ILUMI_${p.c}_${tpl}_${S.fmt}`.replace(/[^\w-]+/g, '-') + '.' + ext;
/* No claude.ai o download passa pela permissão da página (DL); fora de lá, é um link comum. */
function baixar(blob, nome) { if (DL) return saveFile(nome, blob); const u = URL.createObjectURL(blob), a = el('a', { href: u, download: nome }); document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(u), 30000); }
/* Legenda pronta: só junta o que já está na arte com o contato do representante. */
function legendaDe(p) {
  const e = S.e, topo = [e.nome, p.linha && !/sobrepor/i.test(p.linha) ? 'Linha ' + p.linha : ''].filter(Boolean).join(' | ');
  return [topo, [e.sub, 'Código ' + p.c].filter(Boolean).join(' · '), '', e.chamada, '', ...e.dif.map(t => '✅ ' + t), e.dif.length ? '' : null, e.preco, e.extra, e.preco || e.extra ? '' : null,
    'Solicite seu orçamento com ' + rep.nome + ':', linkCurto(p)].filter((t, i, a) => t != null && !(t === '' && a[i - 1] === '')).join('\n');
}
async function copiarLegenda() {
  const c = $('#legenda');
  try { await navigator.clipboard.writeText(c.value); } catch { c.select(); document.execCommand('copy'); }
  avisar('Legenda copiada.');
}
async function compartilhar(files, legenda, seFalhar) {
  if (navigator.canShare?.({ files })) {
    try { await navigator.share({ files, text: legenda }); } catch (e) { if (e.name !== 'AbortError') seFalhar ? seFalhar() : avisar('Não foi possível compartilhar. Baixe a imagem e envie pelo WhatsApp.'); }
    return;
  }
  try { await navigator.clipboard.writeText(legenda); } catch {}
  files.forEach(f => baixar(f, f.name)); avisar('Imagem baixada e legenda copiada. Anexe no WhatsApp Web.');
}
async function baixarPdf(a, p) {
  try {
    await carregarJs('https://cdnjs.cloudflare.com/ajax/libs/jspdf/2.5.1/jspdf.umd.min.js');
    const k = .5, w = a.cv.width * k, h = a.cv.height * k, doc = new jspdf.jsPDF({ unit: 'pt', format: [w, h], orientation: w > h ? 'l' : 'p' });
    doc.addImage(a.cv.toDataURL('image/jpeg', .93), 'JPEG', 0, 0, w, h);
    a.zonas.forEach(z => doc.link(z.x * k, z.y * k, z.w * k, z.h * k, { url: linkZap(p) }));
    baixar(doc.output('blob'), a.file.name.replace('.png', '.pdf'));
  } catch { avisar('Não foi possível gerar o PDF. Verifique a internet e tente de novo.'); }
}
/* Gera em tamanho real e entrega para `depois`: compartilhar direto ou abrir a janela de download. */
async function gerar(ids, depois = mostrarProntas) {
  const p = produto(); if (!p) return;
  if (!rep.nome || !foneOk()) { voltarGerar = () => gerar(ids, depois); preencherRep(); return abrir('#dlg-dados'); }
  const bts = [$('#baixar'), $('#compartilhar')]; bts.forEach(b => b.disabled = true);
  try {
    if (!foto) { foto = await Banco.foto(p.fotos[S.foto] || p.fotos[0]); fotoErro = false; }
    await fontes;
    const artes = [];
    for (const id of ids) {
      const cv = document.createElement('canvas'), zonas = desenharArte(cv, id, S.fmt, dadosArte(p)), t = TEMPLATES.find(x => x.id === id);
      const png = await blobDe(cv, 'image/png'); artes.push({ cv, zonas, t, png, file: new File([png], arquivo(p, id, 'png'), { type: 'image/png' }) });
    }
    guardarHistorico(artes, p); bts.forEach(b => b.disabled = false); await depois(artes, p);
  } catch (e) { console.error(e); avisar('Não foi possível gerar: a foto oficial não carregou. Verifique a internet.'); }
  finally { bts.forEach(b => b.disabled = false); }
}
const enviar = (artes, p) => compartilhar(artes.map(a => a.file), legendaDe(p), () => mostrarProntas(artes, p));   // se o aparelho recusar, abre a janela com os botões
let urls = [];
function mostrarProntas(artes, p) {
  urls.forEach(u => URL.revokeObjectURL(u)); urls = artes.map(a => URL.createObjectURL(a.png));
  $('#pronta-t').textContent = artes.length > 1 ? 'Seus três modelos' : 'Arte pronta';
  const texto = () => $('#legenda').value, bt = (t, f, c = '') => el('button', { className: 'btn ' + c, textContent: t, onclick: f });
  $('#saida').replaceChildren(...artes.map((a, i) => el('div', {}, el('img', { src: urls[i], alt: `${a.t.nome}: ${S.e.nome}` }),
    ...(podeEnviar ? [bt('Compartilhar', () => compartilhar([a.file], texto()), 'p')] : []),
    el('div', { className: 'par' }, bt('PNG', () => baixar(a.png, a.file.name)), bt('JPG', async () => baixar(await blobDe(a.cv, 'image/jpeg'), a.file.name.replace('.png', '.jpg'))), bt('PDF', () => baixarPdf(a, p))),
    )));
  $('#legenda').value = legendaDe(p);
  $('#todas').replaceChildren(...(artes.length > 1 ? [...(podeEnviar ? [bt('Compartilhar os 3', () => compartilhar(artes.map(a => a.file), texto()), 'p')] : []), bt('Baixar os 3', async () => { for (const a of artes) { if (await baixar(a.png, a.file.name) === false) break; await new Promise(r => setTimeout(r, 400)); } })]
    : [bt('Gerar os 3 modelos', () => gerar(TEMPLATES.map(t => t.id)))]));
  abrir('#pronta');
}

/* ---------- histórico ---------- */
function guardarHistorico(artes, p) {
  const h = ler('historico', []), agora = Date.now();
  artes.forEach((a, i) => {
    const m = document.createElement('canvas'); m.width = 220; m.height = Math.round(220 * a.cv.height / a.cv.width);
    const x = m.getContext('2d'); x.imageSmoothingQuality = 'high'; x.drawImage(a.cv, 0, 0, m.width, m.height);
    h.unshift({ id: agora + i, quando: agora, mini: m.toDataURL('image/jpeg', .72), tpl: a.t.id, fmt: S.fmt, c: p.c, foto: S.foto, qr: S.qr, e: structuredClone(S.e) });
  });
  h.length = Math.min(h.length, CONFIG.HISTORICO_MAX);
  while (h.length && !gravar('historico', h)) h.pop(); mostrarRep();
}
function mostrarHistorico() {
  const h = ler('historico', []);
  $('#histTxt').textContent = h.length ? 'Toque em uma arte para abrir de novo. Fica salvo só neste aparelho.' : 'As artes que você compartilhar ou baixar aparecem aqui.';
  $('#hist').replaceChildren(...h.map(i => el('div', {}, el('button', {
    onclick: () => {
      if (!Banco.get(i.c)) return avisar('Este produto não está mais disponível no banco.');
      exemplo = false; S = { ...S, tpl: i.tpl, fmt: i.fmt, c: i.c, foto: i.foto, qr: i.qr, e: structuredClone(i.e) }; $('#comQr').checked = S.qr; if (S.qr) ligarQr(); mostrarProduto(); atualizar(); centrar(); $('#dlg-hist').close(); carregarFoto(); geradorProduto(i.c);
    }
  }, el('img', { src: i.mini, alt: '' }), el('b', { textContent: i.e.nome }), el('small', { textContent: 'Código ' + i.c + ' · ' + new Date(i.quando).toLocaleDateString('pt-BR') })),
    el('button', { className: 'link', textContent: 'Excluir', ariaLabel: 'Excluir do histórico: ' + i.e.nome, onclick: () => { gravar('historico', ler('historico', []).filter(x => x.id !== i.id)); mostrarHistorico(); } }))));
}

/* ---------- eventos ---------- */
async function ligarQr() {
  try { await carregarJs('https://cdnjs.cloudflare.com/ajax/libs/qrcode-generator/1.4.4/qrcode.min.js'); if (S.qr && !foneOk()) avisar('O QR Code aparece depois que você preencher o WhatsApp.'); }
  catch { avisar('Não foi possível carregar o QR Code.'); } pintar();
}
EDIT.forEach(k => $('#' + k).addEventListener('input', e => { if (!S.e) return; S.e[k] = e.target.value; salvarEstado(); pintar(); }));
$('#q').addEventListener('input', () => { limite = 30; listar(); });
$('#comQr').onchange = e => { S.qr = e.target.checked; salvarEstado(); ligarQr(); };
$('#restaurar').onclick = () => { const p = produto(); if (!p) return; S.e = { ...textosPadrao(p), preco: S.e.preco, extra: S.e.extra }; mostrarProduto(); salvarEstado(); pintar(); };
const podeEnviar = !window.claude && (() => { try { return navigator.canShare({ files: [new File(['a'], 'a.png', { type: 'image/png' })] }); } catch { return false; } })();
$('#compartilhar').hidden = !podeEnviar; $('#acoes').classList.toggle('sem-share', !podeEnviar); $('#baixar').classList.toggle('p', !podeEnviar);
$('#baixar').onclick = () => gerar([S.tpl]); $('#compartilhar').onclick = () => gerar([S.tpl], enviar);
$('#copiar').onclick = copiarLegenda;
$('#atual').onclick = () => procurar();
$('#abreDados').onclick = () => { preencherRep(); abrir('#dlg-dados'); }; $('#abreHist').onclick = () => { mostrarHistorico(); abrir('#dlg-hist'); };
const editar = sim => { $('#editar').classList.toggle('aberta', sim); $('#editar').scrollTop = 0; (sim ? $('#fechaEditar') : $('#abreEditar')).focus({ preventScroll: true }); };
$('#abreEditar').onclick = () => editar(true); $('#fechaEditar').onclick = () => editar(false);
$('.palco').addEventListener('click', () => { if ($('#editar').classList.contains('aberta')) editar(false); });
addEventListener('keydown', e => { if (!tela.hidden && e.key === 'Escape' && !$('dialog[open]') && $('#editar').classList.contains('aberta')) editar(false); });
$$('dialog.folha').forEach(d => { d.querySelector('.x').onclick = () => d.close(); d.onclick = e => { if (e.target === d) d.close(); }; });
$('#dlg-dados').addEventListener('close', () => voltarGerar = null);
{ let t; $('#tpls').addEventListener('scroll', () => { clearTimeout(t); t = setTimeout(aoDeslizar, 90); }, { passive: true }); }
new ResizeObserver(() => centrar()).observe($('.palco'));

/* ---------- início ---------- */
/* Chamado a cada abertura: lê os dados do Banco como estão agora e, se vier um código, começa por ele. */
function entrar(codigo) {
  Banco.montar(D); if (exemplo) { S.c = ''; exemplo = false; }
  const pedido = codigo && Banco.get(codigo);
  if (pedido && S.c !== codigo) S = { ...S, c: codigo, foto: 0, e: null };
  let p = produto();
  if (!p) { p = Banco.buscar('conjunto tomada', 'Safira')[0] || Banco.todos()[0]; if (!p) return avisar('Nenhum produto com foto oficial no Banco.'); exemplo = true; S.c = p.c; S.foto = 0; S.e = null; }
  S.e = S.e && 'sub' in S.e ? { ...textosPadrao(p), ...S.e } : textosPadrao(p);
  const tem = (l, x) => l.some(y => JSON.stringify(y) === JSON.stringify(x));   // seleções que saíram da ficha não ficam na arte
  S.e.dif = S.e.dif.filter(x => tem(p.dif, x)); S.e.specs = S.e.specs.filter(x => tem(p.specs, x));
  mostrarRep(); mostrarProduto(); atualizar(); centrar(); carregarFoto();
  if (codigo && !pedido) avisar('Este produto ainda não tem foto oficial para a arte.');
  if (exemplo && !$('dialog[open]')) procurar(false);   // primeira visita: começa pela escolha do produto
}
function sair() { $$('dialog[open]').forEach(d => d.close()); $('#editar').classList.remove('aberta'); }
$('#voltar').onclick = () => history.back();
montarFixos(); $('#comQr').checked = S.qr; if (S.qr) ligarQr();
{ const im = new Image(); im.onload = () => { logo = im; pintar(); }; im.src = LOGO_W; }
const fontes = new Promise(ok => {
  const l = el('link', { rel: 'stylesheet', href: 'https://fonts.googleapis.com/css2?family=Montserrat:wght@500;600;700;800;900&display=swap', onload: ok, onerror: ok }); document.head.append(l);
}).then(() => Promise.all([500, 600, 700, 800, 900].map(w => document.fonts.load(w + ' 20px Montserrat', 'Aç')))).catch(() => {});
fontes.then(pintar);
return { tela, entrar, sair, voltar: $('#voltar') };
  }

  /* ===================== roteamento ===================== */
  var lastView = null;
  function route(fromGo) {
    if (!fromGo) parseHash();
    if (S.view === "gerador") return geradorAbrir(S.p);
    geradorFechar();
    if (S.view === "mktprod" && !mpOn() && !ADMIN) {
      S.view = "home";
      try {
        history.replaceState(null, "", "#/");
      } catch (e) {}
    }
    if (S.view !== "admin") applyTheme();
    document.body.className = "v-" + S.view;
    navCurrent();
    var q = $("#q");
    if (q && document.activeElement !== q) q.value = S.q;
    var changed = lastView !== S.view;
    if (changed || S.view !== "catalogo") {
      lastView = S.view;
      if (S.view === "home") renderHome();
      else if (S.view === "catalogo") renderCatalog();
      else if (S.view === "selecao") renderSelection();
      else if (S.view === "treinamento") renderTreinoView();
      else if (S.view === "marketing") renderMarketing();
      else if (S.view === "mktprod") renderMktProd();
      else renderAdmin();
      if (changed) window.scrollTo(0, 0);
    } else updateResults();
    syncSel();
    if (S.p && BY.has(S.p)) {
      var sw = $("#sw");
      if (!sw || $(".s-code", sw).textContent !== "CÓDIGO " + S.p) openProduct(S.p, "url");
    } else if ($("#sw")) closeProduct(true);
  }
  window.addEventListener("popstate", function () {
    route(false);
  });
  window.addEventListener("hashchange", function () {
    route(false);
  });

  /* ===================== início ===================== */
  function start() {
    gunzip(window.__BP_GZ)
      .then(function (t) {
        D = JSON.parse(t);
        SRV.base = (D.meta || {}).atualizadoEm || "";
        boot();
        setTimeout(srvPing, 0);
      })
      .catch(function () {
        document.getElementById("root").innerHTML =
          '<div class="empty"><h2>Não foi possível abrir o catálogo</h2><p>Atualize o navegador para uma versão recente e recarregue a página.</p></div>';
      });
  }
  function boot() {
    ADMIN = !!sessionUser();
    join();
    applyTheme();
    document.getElementById("root").innerHTML =
      '<button class="skip" data-act="skip">Pular para o conteúdo</button><header class="top" id="top"><div class="top-in" id="topIn"></div></header><main id="app" tabindex="-1"></main>' +
      '<div class="selbar" id="selbar" role="region" aria-label="Seleção atual"><span id="selbarTxt"></span><a class="btn btn-sm" href="#/selecao">Ver seleção</a><button class="x" data-act="clear" aria-label="Limpar seleção">' +
      ic("x") +
      '</button></div><div id="layer"></div>';
    SEL.list = SEL.list.filter(function (c) {
      return BY.has(c);
    });
    saveSel();
    var after = SS.get("bp_after", null);
    if (after) {
      SS.del("bp_after");
      try {
        history.replaceState(null, "", after.hash);
      } catch (e) {}
    }
    parseHash();
    renderTop();
    route(true);
    if (after && after.msg) toast(after.msg, 4000);
    initCaps();
  }

  /* ===================== busca inteligente ===================== */
  var SYN = {
    preta: ["pt", "preta", "preto"],
    preto: ["pt", "preta", "preto"],
    pretas: ["pt", "preta"],
    pretos: ["pt", "preto"],
    branca: ["br", "branca", "branco"],
    branco: ["br", "branca", "branco"],
    cinza: ["cz", "cinza"],
    vermelha: ["verm", "vm", "vermelh"],
    vermelho: ["verm", "vm", "vermelh"],
    amarela: ["am", "amarel"],
    azul: ["az", "azul"],
    interruptor: ["inter"],
    interruptores: ["inter"],
    tecla: ["inter"],
    teclas: ["inter"],
    plugue: ["pino", "plug"],
    plug: ["pino", "plug"],
    macho: ["pino"],
    tomadas: ["tomada"],
    benjamim: ["saidas", "barra", "adaptador"],
    benjamin: ["saidas", "barra", "adaptador"],
    dimmer: ["variador"],
    dimer: ["variador"],
    espelho: ["placa"],
    espelhos: ["placa"],
    caixinha: ["caixa"],
    campainha: ["campainha", "cigarra", "pulsador"],
    internet: ["rj45"],
    rede: ["rj45", "rede"],
    lan: ["rj45"],
    cat6: ["cat6", "rj45"],
    ethernet: ["rj45"],
    telefone: ["rj11", "telefone", "telebras"],
    tv: ["antena"],
    antena: ["antena"],
    coaxial: ["antena"],
    carregador: ["usb"],
    celular: ["usb"],
    chuveiro: ["25a", "bipolar"],
    lampada: ["soquete", "plafon", "receptaculo", "lumin"],
    lampadas: ["soquete", "plafon", "receptaculo", "lumin"],
    extensao: ["extensao", "ext"],
    extensoes: ["extensao", "ext"],
    regua: ["filtro", "barra"],
    ventilador: ["ventilacao"],
    cego: ["cego", "cega"],
    cega: ["cego", "cega"],
    modulo: ["modulo"],
    modulos: ["modulo"],
    conjunto: ["cj"],
    conjuntos: ["cj"],
    disjuntor: ["disj"],
    disjuntores: ["disj"],
    quadro: ["quadro", "cdt"],
    sobrepor: ["sobrepor", "sob"],
    emenda: ["conector"],
    enforca: ["abracadeira"],
    pacote: ["pct"],
    caixa: ["caixa", "cx"],
  };
  function smartQuery(q) {
    q = nrm(q);
    q = q
      .replace(/three[\s-]?way|3[\s-]?way|treeway/g, "paralelo")
      .replace(/four[\s-]?way|4[\s-]?way/g, "intermediario")
      .replace(/(\d+)\s*(a|amperes?)\b/g, "$1a")
      .replace(/(\d+)\s*v\b/g, "$1v")
      .replace(/tomada\s+de\s+/g, "tomada ")
      .replace(/\bpino\s+(t|tipo\s*t)\b/g, "saidas")
      .replace(/\bem\s+t\b/g, "saidas")
      .replace(/\b(de|da|do|para|pra|com|c\/)\b/g, " ");
    return q;
  }
  function scoreAlt(p, t) {
    var s = -1;
    if (p._cn === t) s = 120;
    else if (p._cn.indexOf(t) === 0) s = 70;
    else if (p._cn.indexOf(t) >= 0) s = 35;
    else if ((" " + p._nn).indexOf(" " + t) >= 0) s = 28;
    else if (p._nn.indexOf(t) >= 0) s = 18;
    else if (p._h.indexOf(t) >= 0) s = 6;
    return s;
  }
  scoreQ = function (p, tk) {
    var sc = 0;
    for (var i = 0; i < tk.length; i++) {
      var t = tk[i],
        alts = SYN[t] ? [t].concat(SYN[t]) : [t],
        best = -1;
      for (var j = 0; j < alts.length; j++) {
        var s = scoreAlt(p, alts[j]);
        if (j > 0 && s === 6) s = -1;
        if (s > best) best = s;
        if (best >= 120) break;
      }
      if (best < 0) return -1;
      sc += best;
    }
    return sc;
  };
  tokens = function (q) {
    return smartQuery(q)
      .split(/[\s,;]+/)
      .filter(Boolean);
  };
  /* ===================== 3D por linha ===================== */
  function d3List(l) {
    var raw = (D.linha3d || {})[l];
    if (!raw) return [];
    return String(raw)
      .split(/[\s,;]+/)
      .filter(isUrl)
      .map(function (u) {
        return { u: u, n: /-pr\b|-preto|-preta/i.test(u) ? "Preto" : /-br\b|-branco|-branca/i.test(u) ? "Branco" : "" };
      });
  }
  function open3d(l, idx) {
    var L = d3List(l);
    if (!L.length) return;
    idx = idx || 0;
    var old = $(".d3w");
    if (old) old.remove();
    var it = L[idx],
      w = document.createElement("div");
    w.className = "sw d3w";
    var tabs =
      L.length > 1
        ? '<div class="segc">' +
          L.map(function (x, i) {
            return (
              '<button class="' +
              (i === idx ? "on" : "") +
              '" data-act="d3t" data-v="' +
              esc(l) +
              '" data-i="' +
              i +
              '">' +
              esc(x.n || "Modelo " + (i + 1)) +
              "</button>"
            );
          }).join("") +
          "</div>"
        : "";
    w.innerHTML =
      '<div class="d3m" role="dialog" aria-modal="true" aria-label="Linha ' +
      esc(l) +
      ' em 3D"><div class="d3h"><b>Linha ' +
      esc(l) +
      " em 3D</b>" +
      tabs +
      '<span class="sp"></span><a class="btn btn-g btn-sm" href="' +
      esc(it.u) +
      '" target="_blank" rel="noopener">Abrir em nova aba</a><button class="xbtn" data-act="d3x" aria-label="Fechar">' +
      ic("x") +
      "</button></div>" +
      '<iframe src="' +
      esc(it.u) +
      '" title="Linha ' +
      esc(l) +
      ' em 3D" allow="fullscreen; xr-spatial-tracking; accelerometer; gyroscope" allowfullscreen></iframe><p class="d3n">Se o 3D não aparecer aqui, use “Abrir em nova aba”.</p></div>';
    w.addEventListener("mousedown", function (e) {
      if (e.target === w) {
        w.remove();
        if (!$("#layer").children.length) document.body.style.overflow = "";
      }
    });
    $("#layer").appendChild(w);
    document.body.style.overflow = "hidden";
    $(".xbtn", w).focus();
  }
  function d3Banner() {
    if (S.linha.length !== 1) return "";
    var l = S.linha[0];
    if (!d3List(l).length) return "";
    return (
      '<div class="d3b" style="' +
      lcStyle(l) +
      '"><span class="d3i">' +
      ic("cube") +
      "</span><div><b>Explore a linha " +
      esc(l) +
      ' em 3D</b><span>Gire, aproxime e veja o monobloco de todos os ângulos.</span></div><button class="btn btn-p" data-act="d3" data-v="' +
      esc(l) +
      '">Ver em 3D</button></div>'
    );
  }

  /* ===================== treinamento em PowerPoint ===================== */
  /* Monta um .pptx de treinamento (vendedores externos, lojistas e balconistas) a partir da seleção.
   Tudo que é fato vem do cadastro; o conteúdo de venda escrito por IA é opcional e vem marcado. */
  var TR_LOGIST = /^(Dimensões com embalagem|Peso líquido|Código de barras|Embalagem de transporte|Linha)$/i;
  var TR_SPECS = [
    "Corrente nominal",
    "Tensão nominal",
    "Potência máxima",
    "Potência",
    "Configuração",
    "Cor",
    "Tamanho",
    "Capacidade",
    "Comprimento do cabo",
    "Comprimento",
    "Número de vias",
    "Instalação",
    "Medidas",
    "Tipo de cabo",
    "Embalagem de venda",
  ];
  function trCap(s) {
    s = String(s || "").trim();
    return s.charAt(0).toUpperCase() + s.slice(1);
  }
  function trTitle(n) {
    /* nome do cadastro vem em CAIXA ALTA: deixa legível sem mexer em siglas e medidas */
    return String(n || "")
      .toLowerCase()
      .replace(/(^|[\s(\/-])([a-zà-ú])/g, function (m, a, b) {
        return a + b.toUpperCase();
      })
      .replace(/\b(\d)p\+t\b/gi, "$1P+T")
      .replace(/\b(\d)p\b/gi, "$1P")
      .replace(/\bPp\b/g, "PP")
      .replace(/\b(\d+)a\b/gi, "$1A")
      .replace(/\b(\d+)v~?/gi, function (m) {
        return m.toUpperCase();
      })
      .replace(/\b(\d+)w\b/gi, "$1W")
      .replace(
        /\b(Usb|Rj\d+|Cj|Pct|Br|Pt|Cz|Inmetro|Led|Ip\d+|Tv|Hdmi|Nbr|2p\+T|2p|3p|Gp|Pc|Cx|Dr|Idr)\b/g,
        function (m) {
          return m.toUpperCase();
        },
      )
      .replace(/\b(De|Da|Do|Das|Dos|E|Com|Para|Em|C\/)\b/g, function (m, x, i) {
        return i ? m.toLowerCase() : m;
      });
  }
  function trPrep(p) {
    var specs = {},
      feats = [];
    String(p.carac || "")
      .split(/\n+/)
      .forEach(function (l) {
        l = l.replace(/^[•\-\*]\s*/, "").trim();
        if (!l) return;
        var m = /^([^:]{2,40}):\s*(.+)$/.exec(l);
        if (m) {
          var k = trCap(m[1].trim());
          if (!TR_LOGIST.test(k) && !/^Código de barras/i.test(k)) specs[k] = trCap(m[2].trim());
          if (/^Código de barras/i.test(k)) specs._ean = m[2].replace(/\D/g, "");
          if (/^Embalagem de transporte/i.test(k)) specs._transp = m[2].trim();
        } else feats.push(trCap(l));
      });
    var desc = String(p.desc || "")
      .replace(/\s*Produto com certifica(?:[^.]|\.\d)*\.?/i, "")
      .trim();
    var master = "";
    (p.sp || []).forEach(function (x) {
      var f = D.campos[x[0]];
      if (f && f.g === "Caixa Master" && /^Qtde/i.test(f.l)) master = x[1];
    });
    var cm = p.cm,
      cert = cm && cm.num && !certExpired(cm) ? cm.num : "";
    return {
      c: p.c,
      n: trTitle(p.n),
      raw: p,
      linha: p.linha || "",
      fam: p.familia || "Outros produtos",
      cat: p.categoria || "",
      desc: desc,
      aplic: trCap(String(p.aplic || "").trim()),
      feats: feats,
      specs: specs,
      ean: specs._ean || "",
      transp: specs._transp || "",
      venda: specs["Embalagem de venda"] || "",
      master: master,
      cert: cert,
      i: p.i,
    };
  }
  function trKeySpecs(t, max) {
    var out = [];
    TR_SPECS.forEach(function (k) {
      if (out.length < max && t.specs[k] && k !== "Embalagem de venda") out.push([k, t.specs[k]]);
    });
    return out;
  }
  function trClip(s, n) {
    s = String(s || "").trim();
    if (s.length <= n) return s;
    var c = s.slice(0, n);
    var i = Math.max(c.lastIndexOf(". "), c.lastIndexOf("; "));
    if (i > n * 0.55) return c.slice(0, i + 1);
    i = c.lastIndexOf(" ");
    return c.slice(0, i > 0 ? i : n).replace(/[,;:]$/, "") + "…";
  }
  function trFirst(s) {
    var m = /^[^.;]+/.exec(String(s || ""));
    return m ? m[0].trim() : "";
  }
  function trHex(h) {
    return String(h || "")
      .replace("#", "")
      .toUpperCase();
  }
  function trMix(a, b, t) {
    return trHex(mixc("#" + trHex(a), "#" + trHex(b), t));
  }
  function trFg(h) {
    return trHex(fgOn("#" + trHex(h)));
  }
  /* estimativa de altura de texto (pol.) para empilhar blocos sem estourar o slide */
  function trH(txt, w, pt, ls) {
    var cpl = Math.max(8, Math.floor(w / (pt * 0.0068)));
    var lines = 0;
    String(txt || "")
      .split("\n")
      .forEach(function (par) {
        lines += Math.max(1, Math.ceil(par.length / cpl));
      });
    return (lines * pt * (ls || 1.22)) / 72 + 0.08;
  }

  function trGroups(ts, by) {
    var g = [],
      gi = {};
    ts.forEach(function (t) {
      var k = by === "linha" ? (t.linha ? "Linha " + t.linha : t.fam) : t.fam;
      if (gi[k] == null) {
        gi[k] = g.length;
        g.push({ k: k, linha: by === "linha" ? t.linha : "", items: [] });
      }
      g[gi[k]].items.push(t);
    });
    g.forEach(function (x) {
      if (!x.linha) {
        var ls = {};
        x.items.forEach(function (t) {
          if (t.linha) ls[t.linha] = 1;
        });
        var k = Object.keys(ls);
        if (
          k.length === 1 &&
          k.length &&
          x.items.every(function (t) {
            return t.linha === k[0];
          })
        )
          x.linha = k[0];
      }
    });
    return g;
  }

  function trQuiz(ts, max) {
    var qs = [],
      used = {};
    if (ts.length < 2) return qs;
    function pick(arr, n, not) {
      var a = arr.filter(function (x) {
        return not.indexOf(x) < 0;
      });
      for (var i = a.length - 1; i > 0; i--) {
        var j = Math.floor(Math.random() * (i + 1)),
          k = a[i];
        a[i] = a[j];
        a[j] = k;
      }
      return a.slice(0, n);
    }
    function shuffle(o, ok) {
      var a = o.slice();
      for (var i = a.length - 1; i > 0; i--) {
        var j = Math.floor(Math.random() * (i + 1)),
          k = a[i];
        a[i] = a[j];
        a[j] = k;
      }
      return { opcoes: a, correta: a.indexOf(ok) };
    }
    var withA = ts.filter(function (t) {
      return t.aplic && trFirst(t.aplic).length > 8;
    });
    var aplicSeen = {};
    /* indicação: "para X, qual produto?" */
    withA.forEach(function (t) {
      if (qs.length >= Math.ceil(max / 2) + 1) return;
      var ap = trFirst(t.aplic);
      if (aplicSeen[ap]) return;
      var others = ts.filter(function (o) {
        return o !== t && o.n !== t.n && trFirst(o.aplic) !== ap;
      });
      if (others.length < 1) return;
      var same = others.filter(function (o) {
          return o.fam === t.fam;
        }),
        pool = (same.length >= 2 ? same : others).map(function (o) {
          return o.n;
        });
      var wrong = pick(
        pool.filter(function (n, i, a) {
          return a.indexOf(n) === i;
        }),
        2,
        [t.n],
      );
      if (!wrong.length) return;
      aplicSeen[ap] = 1;
      used[t.c] = 1;
      var s = shuffle([t.n].concat(wrong), t.n);
      qs.push({
        pergunta: "Um cliente procura algo para: “" + trClip(ap, 90) + "”. Qual produto você indica?",
        opcoes: s.opcoes,
        correta: s.correta,
        explicacao:
          t.n +
          " (cód. " +
          t.c +
          ") é indicado para " +
          trClip(t.aplic.charAt(0).toLowerCase() + t.aplic.slice(1), 140),
      });
    });
    /* especificação: "qual a corrente/tensão/... do produto?" */
    [
      "Corrente nominal",
      "Tensão nominal",
      "Potência máxima",
      "Configuração",
      "Comprimento do cabo",
      "Cor",
      "Tamanho",
    ].forEach(function (k) {
      ts.forEach(function (t) {
        if (qs.length >= max || used[t.c] || !t.specs[k]) return;
        var vals = {};
        P.forEach(function (p) {
          var m = new RegExp("(^|\\n)[•\\-\\*]?\\s*" + k + ":\\s*([^\\n]+)", "i").exec(p.carac || "");
          if (m) vals[trCap(m[2].trim())] = 1;
        });
        var wrong = pick(
          Object.keys(vals).filter(function (v) {
            return v.length < 60;
          }),
          2,
          [t.specs[k]],
        );
        if (wrong.length < 2) return;
        used[t.c] = 1;
        var s = shuffle([t.specs[k]].concat(wrong), t.specs[k]);
        qs.push({
          pergunta:
            "Qual é " +
            (/^(Cor|Configuração|Potência|Tensão|Corrente|Capacidade)/.test(k) ? "a " : "o ") +
            k.toLowerCase() +
            " do produto " +
            t.n +
            " (cód. " +
            t.c +
            ")?",
          opcoes: s.opcoes,
          correta: s.correta,
          explicacao: k + " do " + t.c + ": " + t.specs[k] + ".",
        });
      });
    });
    return qs.slice(0, max);
  }

  /* ===================== treinamento: motor de montagem do PowerPoint =====================
   Monta o .pptx a partir do modelo do Canva (slides originais, com vídeos e fontes embutidas)
   e de slides novos desenhados no mesmo estilo. Tudo roda no navegador com JSZip. */
  var TRE_EMU = 914400,
    TRE_W = 20,
    TRE_H = 11.25;
  function treX(s) {
    return String(s == null ? "" : s)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, "");
  }
  function treE(v) {
    return Math.round(v * TRE_EMU);
  }
  /* ---- um slide novo ---- */
  function TreSlide(M, bg) {
    this.M = M;
    this.sh = [];
    this.rels = [
      [
        "rId1",
        "http://schemas.openxmlformats.org/officeDocument/2006/relationships/slideLayout",
        "../slideLayouts/slideLayout7.xml",
      ],
    ];
    this.id = 2;
    this.notes = "";
    this.media = {};
    if (bg) this.pic(0, 0, TRE_W, TRE_H, M.alias[bg] || bg);
  }
  TreSlide.prototype.logo = function (white) {
    return this.pic(15.981, 0.316, 2.894, 0.705, this.M.alias[white ? "image10.png" : "image5.png"], { b: 29.52 });
  };
  TreSlide.prototype.rel = function (target) {
    for (var i = 0; i < this.rels.length; i++) if (this.rels[i][2] === target) return this.rels[i][0];
    var id = "rId" + (this.rels.length + 1);
    this.rels.push([id, "http://schemas.openxmlformats.org/officeDocument/2006/relationships/image", target]);
    return id;
  };
  TreSlide.prototype.nid = function () {
    return this.id++;
  };
  /* imagem do modelo (nome do arquivo de mídia) ou nova ({name,data}) */
  TreSlide.prototype.pic = function (x, y, w, h, src, crop) {
    var name = typeof src === "string" ? src : src.name;
    if (typeof src !== "string") this.media[name] = src.data;
    var r = this.rel("../media/" + name),
      id = this.nid(),
      c = crop
        ? "<a:srcRect" +
          ["l", "t", "r", "b"]
            .map(function (k) {
              return crop[k] ? " " + k + '="' + Math.round(crop[k] * 1000) + '"' : "";
            })
            .join("") +
          "/>"
        : "";
    this.sh.push(
      '<p:pic><p:nvPicPr><p:cNvPr id="' +
        id +
        '" name="Imagem ' +
        id +
        '"/><p:cNvPicPr><a:picLocks noChangeAspect="1"/></p:cNvPicPr><p:nvPr/></p:nvPicPr><p:blipFill><a:blip r:embed="' +
        r +
        '"/>' +
        c +
        '<a:stretch><a:fillRect/></a:stretch></p:blipFill><p:spPr><a:xfrm><a:off x="' +
        treE(x) +
        '" y="' +
        treE(y) +
        '"/><a:ext cx="' +
        treE(w) +
        '" cy="' +
        treE(h) +
        '"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></p:spPr></p:pic>',
    );
    return this;
  };
  /* imagem encaixada (contain) */
  TreSlide.prototype.fit = function (x, y, w, h, img, pad) {
    pad = pad || 0;
    var k = Math.min((w - 2 * pad) / img.w, (h - 2 * pad) / img.h),
      iw = img.w * k,
      ih = img.h * k;
    return this.pic(x + (w - iw) / 2, y + (h - ih) / 2, iw, ih, img);
  };
  TreSlide.prototype.rect = function (x, y, w, h, o) {
    o = o || {};
    var id = this.nid(),
      geom = o.r
        ? '<a:prstGeom prst="roundRect"><a:avLst><a:gd name="adj" fmla="val ' +
          Math.round(Math.min(50000, (o.r / Math.min(w, h)) * 100000)) +
          '"/></a:avLst></a:prstGeom>'
        : '<a:prstGeom prst="' + (o.shape || "rect") + '"><a:avLst/></a:prstGeom>';
    var fill = o.fill
        ? '<a:solidFill><a:srgbClr val="' +
          o.fill +
          '">' +
          (o.alpha != null ? '<a:alpha val="' + Math.round(o.alpha * 1000) + '"/>' : "") +
          "</a:srgbClr></a:solidFill>"
        : "<a:noFill/>",
      ln = o.line
        ? '<a:ln w="' +
          Math.round((o.lw || 1.5) * 12700) +
          '"><a:solidFill><a:srgbClr val="' +
          o.line +
          '"/></a:solidFill></a:ln>'
        : "<a:ln><a:noFill/></a:ln>";
    this.sh.push(
      '<p:sp><p:nvSpPr><p:cNvPr id="' +
        id +
        '" name="Forma ' +
        id +
        '"/><p:cNvSpPr/><p:nvPr/></p:nvSpPr><p:spPr><a:xfrm><a:off x="' +
        treE(x) +
        '" y="' +
        treE(y) +
        '"/><a:ext cx="' +
        treE(w) +
        '" cy="' +
        treE(h) +
        '"/></a:xfrm>' +
        geom +
        fill +
        ln +
        '</p:spPr><p:txBody><a:bodyPr/><a:lstStyle/><a:p><a:endParaRPr lang="pt-BR"/></a:p></p:txBody></p:sp>',
    );
    return this;
  };
  /* texto: paras = [{t|runs, sz, b, c, font, algn, bullet, after, ls}] */
  TreSlide.prototype.text = function (x, y, w, h, paras, o) {
    o = o || {};
    var id = this.nid();
    if (!Array.isArray(paras)) paras = [paras];
    var P = paras
      .map(function (p) {
        if (typeof p === "string") p = { t: p };
        var runs = p.runs || [{ t: p.t }];
        var ppr =
          '<a:pPr algn="' +
          (p.algn || o.algn || "l") +
          '"' +
          (p.bullet ? ' marL="' + treE(0.32) + '" indent="-' + treE(0.32) + '"' : ' marL="0" indent="0"') +
          ">" +
          '<a:lnSpc><a:spcPct val="' +
          Math.round((p.ls || o.ls || 1.05) * 100000) +
          '"/></a:lnSpc><a:spcBef><a:spcPts val="0"/></a:spcBef><a:spcAft><a:spcPts val="' +
          Math.round((p.after != null ? p.after : o.after || 0) * 100) +
          '"/></a:spcAft>' +
          (p.bullet
            ? '<a:buClr><a:srgbClr val="' +
              (p.bc || o.bc || "23A802") +
              '"/></a:buClr><a:buFont typeface="Arial"/><a:buChar char="•"/>'
            : "<a:buNone/>") +
          "</a:pPr>";
        var rs = runs
          .map(function (r) {
            var sz = r.sz || p.sz || o.sz || 24,
              b = r.b != null ? r.b : p.b != null ? p.b : o.b,
              font = r.font || p.font || o.font || (b ? "Gotham Bold" : "Gotham"),
              c = r.c || p.c || o.c || "FFFFFF";
            return (
              '<a:r><a:rPr lang="pt-BR" sz="' +
              Math.round(sz * 100) +
              '"' +
              (b && font !== "Gotham Bold" && font !== "Gotham Heavy" ? ' b="1"' : "") +
              (r.i ? ' i="1"' : "") +
              (o.caps || p.caps ? ' cap="all"' : "") +
              ' spc="' +
              (r.spc != null ? r.spc : p.spc != null ? p.spc : o.spc || 0) +
              '" dirty="0"><a:solidFill><a:srgbClr val="' +
              c +
              '"/></a:solidFill><a:latin typeface="' +
              font +
              '"/><a:ea typeface="' +
              font +
              '"/><a:cs typeface="' +
              font +
              '"/><a:sym typeface="' +
              font +
              '"/></a:rPr><a:t>' +
              treX(r.t) +
              "</a:t></a:r>"
            );
          })
          .join("");
        return "<a:p>" + ppr + rs + "</a:p>";
      })
      .join("");
    var ins = o.inset != null ? treE(o.inset) : 0;
    this.sh.push(
      '<p:sp><p:nvSpPr><p:cNvPr id="' +
        id +
        '" name="Texto ' +
        id +
        '"/><p:cNvSpPr txBox="1"/><p:nvPr/></p:nvSpPr><p:spPr><a:xfrm><a:off x="' +
        treE(x) +
        '" y="' +
        treE(y) +
        '"/><a:ext cx="' +
        treE(w) +
        '" cy="' +
        treE(h) +
        '"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom><a:noFill/></p:spPr><p:txBody><a:bodyPr wrap="square" lIns="' +
        ins +
        '" tIns="' +
        ins +
        '" rIns="' +
        ins +
        '" bIns="' +
        ins +
        '" anchor="' +
        (o.anchor || "t") +
        '" rtlCol="0">' +
        (o.shrink ? "<a:normAutofit/>" : "<a:noAutofit/>") +
        "</a:bodyPr><a:lstStyle/>" +
        P +
        "</p:txBody></p:sp>",
    );
    return this;
  };
  TreSlide.prototype.xml = function () {
    return (
      '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><p:sld xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main"><p:cSld><p:spTree><p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="0" cy="0"/><a:chOff x="0" y="0"/><a:chExt cx="0" cy="0"/></a:xfrm></p:grpSpPr>' +
      this.sh.join("") +
      "</p:spTree></p:cSld><p:clrMapOvr><a:masterClrMapping/></p:clrMapOvr></p:sld>"
    );
  };
  TreSlide.prototype.relsXml = function () {
    return (
      '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
      this.rels
        .map(function (r) {
          return '<Relationship Id="' + r[0] + '" Type="' + r[1] + '" Target="' + treX(r[2]) + '"/>';
        })
        .join("") +
      "</Relationships>"
    );
  };

  /* ---- montagem do pacote ----
   plan: [{tpl:n, notes} | {gen:TreSlide}]; getMedia(name)->Promise<ArrayBuffer>; prog(msg) */
  function treNotesXml(txt, n) {
    var ps = String(txt || "")
      .split("\n")
      .map(function (l) {
        return '<a:p><a:r><a:rPr lang="pt-BR" dirty="0"/><a:t>' + treX(l) + "</a:t></a:r></a:p>";
      })
      .join("");
    return (
      '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><p:notes xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main"><p:cSld><p:spTree><p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr/><p:sp><p:nvSpPr><p:cNvPr id="2" name="Imagem do slide"/><p:cNvSpPr><a:spLocks noGrp="1" noRot="1" noChangeAspect="1"/></p:cNvSpPr><p:nvPr><p:ph type="sldImg"/></p:nvPr></p:nvSpPr><p:spPr/></p:sp><p:sp><p:nvSpPr><p:cNvPr id="3" name="Anotações"/><p:cNvSpPr><a:spLocks noGrp="1"/></p:cNvSpPr><p:nvPr><p:ph type="body" idx="1"/></p:nvPr></p:nvSpPr><p:spPr/><p:txBody><a:bodyPr/><a:lstStyle/>' +
      ps +
      "</p:txBody></p:sp></p:spTree></p:cSld><p:clrMapOvr><a:masterClrMapping/></p:clrMapOvr></p:notes>"
    );
  }
  function treBuild(JSZip, M, plan, getMedia, prog) {
    var z = new JSZip(),
      c = M.core,
      CT = "application/vnd.openxmlformats-officedocument.presentationml.",
      ov = [],
      srels = [],
      sids = [],
      need = {},
      extra = {};
    Object.keys(c).forEach(function (k) {
      if (k !== "[Content_Types].xml" && k !== "ppt/presentation.xml" && k !== "ppt/_rels/presentation.xml.rels")
        z.file(k, c[k]);
    });
    Object.keys(M.fonts).forEach(function (k) {
      z.file(k, M.fonts[k], { base64: true });
    });
    plan.forEach(function (it, i) {
      var n = i + 1,
        xml,
        rels;
      if (it.gen) {
        xml = it.gen.xml();
        rels = it.gen.relsXml();
        Object.keys(it.gen.media).forEach(function (k) {
          extra[k] = it.gen.media[k];
        });
      } else {
        var t = M.slides[it.tpl - 1];
        xml = t.xml;
        rels = t.rels;
      }
      var notes = it.gen ? it.gen.notes : it.notes;
      if (notes) {
        rels = rels.replace(
          "</Relationships>",
          '<Relationship Id="rIdN1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/notesSlide" Target="../notesSlides/notesSlide' +
            n +
            '.xml"/></Relationships>',
        );
        z.file("ppt/notesSlides/notesSlide" + n + ".xml", treNotesXml(notes, n));
        z.file(
          "ppt/notesSlides/_rels/notesSlide" + n + ".xml.rels",
          '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/notesMaster" Target="../notesMasters/notesMaster1.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/slide" Target="../slides/slide' +
            n +
            '.xml"/></Relationships>',
        );
        ov.push(
          '<Override PartName="/ppt/notesSlides/notesSlide' + n + '.xml" ContentType="' + CT + 'notesSlide+xml"/>',
        );
      }
      rels.replace(/Target="\.\.\/media\/([^"]+)"/g, function (m, f) {
        if (!extra[f]) need[f] = 1;
        return m;
      });
      z.file("ppt/slides/slide" + n + ".xml", xml);
      z.file("ppt/slides/_rels/slide" + n + ".xml.rels", rels);
      ov.push('<Override PartName="/ppt/slides/slide' + n + '.xml" ContentType="' + CT + 'slide+xml"/>');
      srels.push(
        '<Relationship Id="rIdS' +
          n +
          '" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/slide" Target="slides/slide' +
          n +
          '.xml"/>',
      );
      sids.push('<p:sldId id="' + (255 + n) + '" r:id="rIdS' + n + '"/>');
    });
    ov.push(
      '<Override PartName="/ppt/notesMasters/notesMaster1.xml" ContentType="' + CT + 'notesMaster+xml"/>',
      '<Override PartName="/ppt/theme/theme2.xml" ContentType="application/vnd.openxmlformats-officedocument.theme+xml"/>',
    );
    z.file("[Content_Types].xml", c["[Content_Types].xml"].replace("</Types>", ov.join("") + "</Types>"));
    z.file(
      "ppt/_rels/presentation.xml.rels",
      c["ppt/_rels/presentation.xml.rels"].replace(
        "</Relationships>",
        srels.join("") +
          '<Relationship Id="rIdNM" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/notesMaster" Target="notesMasters/notesMaster1.xml"/></Relationships>',
      ),
    );
    z.file(
      "ppt/presentation.xml",
      c["ppt/presentation.xml"].replace(
        "<p:sldIdLst></p:sldIdLst>",
        '<p:notesMasterIdLst><p:notesMasterId r:id="rIdNM"/></p:notesMasterIdLst><p:sldIdLst>' +
          sids.join("") +
          "</p:sldIdLst>",
      ),
    );
    Object.keys(extra).forEach(function (k) {
      z.file("ppt/media/" + k, extra[k], { base64: typeof extra[k] === "string" });
    });
    var names = Object.keys(need),
      done = 0;
    return treMapLimit(names, 6, function (f) {
      return getMedia(f).then(function (b) {
        z.file("ppt/media/" + f, b);
        done++;
        if (prog) prog(done, names.length);
      });
    }).then(function () {
      return z.generateAsync({
        type: typeof window !== "undefined" ? "blob" : "nodebuffer",
        mimeType: "application/vnd.openxmlformats-officedocument.presentationml.presentation",
        compression: "DEFLATE",
        compressionOptions: { level: 3 },
      });
    });
  }
  function treMapLimit(arr, n, fn) {
    var i = 0;
    return new Promise(function (res, rej) {
      var run = 0,
        fail = null;
      if (!arr.length) return res();
      function next() {
        if (fail) return;
        if (i >= arr.length) {
          if (!run) res();
          return;
        }
        var k = i++;
        run++;
        Promise.resolve(fn(arr[k])).then(
          function () {
            run--;
            next();
          },
          function (e) {
            fail = e;
            rej(e);
          },
        );
      }
      for (var j = 0; j < Math.min(n, arr.length); j++) next();
    });
  }
  /* ===================== treinamento: conteúdo ===================== */
  /* Blocos na ordem do treinamento do Canva. tpl = slides originais (com vídeos e QR Codes 3D). */
  var TR_BLOCOS = [
    {
      id: "I9",
      nome: "Linha I9",
      grupo: "linhas",
      linhas: ["I9"],
      tpl: [15, 16, 17, 18, 19],
      cor: "B8212D",
      qr: 1,
      tipo: "linha",
      feat: [
        "Suporte com furos ajustáveis, que corrigem imperfeições na instalação da caixa de embutir",
        "Placa de baixa altura, que se incorpora ao ambiente",
        "Módulo compacto, feito para adaptação em corpo de conduletes",
      ],
      tem: ["Conjuntos montados", "Placas 4x2 e 4x4", "Módulos", "Corpo e suporte para conduletes"],
    },
    {
      id: "Vivaz",
      nome: "Linha Vivaz",
      grupo: "linhas",
      linhas: ["Vivaz", "Vivaz Preta"],
      tpl: [20, 21, 22, 23, 24],
      cor: "5E326B",
      qr: 1,
      tipo: "linha",
      feat: [
        "Placa com proteção UV e acabamento espelhado",
        "Placa de baixa altura, que se incorpora ao ambiente",
        "Suporte com furos ajustáveis, que corrigem imperfeições na instalação da caixa",
      ],
      tem: ["Conjuntos montados", "Placas 4x4", "Módulos", "Vivaz Preta: placas e módulos avulsos"],
    },
    {
      id: "Slim",
      nome: "Linha Slim",
      grupo: "linhas",
      linhas: ["Slim"],
      tpl: [25, 26, 27, 28, 29],
      cor: "4D2937",
      qr: 1,
      tipo: "linha",
      feat: [
        "Módulos removidos com uma chave de fenda encaixada no alojamento",
        "Suporte com furos ajustáveis, que corrigem imperfeições na instalação da caixa",
        "Pequenas abas para nivelamento",
      ],
      tem: ["Conjuntos montados", "Placas 4x2 e 4x4", "Módulos BR e PT", "Slim Box, Slim Móveis e Slim Retangular"],
    },
    {
      id: "Lev",
      nome: "Linha Lev",
      grupo: "linhas",
      linhas: ["Lev"],
      tpl: [30, 31, 32, 33, 34],
      cor: "1C517D",
      qr: 1,
      tipo: "linha",
      feat: [
        "Tampões que ocultam os parafusos de fixação das placas",
        "Suporte e placa em uma única peça",
        "Remoção dos módulos pela parte de trás da placa",
        "Usa os módulos da linha Slim (branco e preto)",
      ],
      tem: ["Conjuntos montados", "Placas 4x2 e 4x4"],
    },
    {
      id: "Safira",
      nome: "Linha Safira",
      grupo: "linhas",
      linhas: ["Safira"],
      tpl: [35, 36, 37, 38],
      cor: "C25629",
      qr: 1,
      tipo: "linha",
      feat: ["Placa em termoplástico com acabamento espelhado", "Tampões que ocultam os parafusos de fixação da placa"],
      tem: ["Conjuntos montados", "Placas 4x2 e 4x4"],
    },
    {
      id: "Stylus",
      nome: "Linha Stylus",
      grupo: "linhas",
      linhas: ["Stylus"],
      tpl: [39, 40, 41, 42],
      cor: "008044",
      qr: 1,
      tipo: "linha",
      feat: ["Parafusos com fenda combinada e tratamento antiferrugem", "Placa cega redonda de 3 e 4 polegadas"],
      tem: ["Conjuntos montados", "Placas 4x2 e 4x4", "Placas redondas", "Conjuntos sem placa"],
    },
    {
      id: "Sobrepor",
      nome: "Linha Sobrepor",
      grupo: "linhas",
      linhas: ["Sobrepor"],
      tpl: [43, 44, 45],
      cor: "6E4BC8",
      tipo: "linha",
      feat: ["Versões box, econômica e retangular", "Instalação aparente, sem quebrar a parede"],
      tem: ["Box", "Econômica", "Retangular"],
    },
    {
      id: "OutrosIT",
      nome: "Outros interruptores e tomadas",
      grupo: "linhas",
      fam: "Interruptores e Tomadas",
      semLinha: 1,
      tpl: [],
      cor: "149546",
      tipo: "linha",
      feat: [],
      tem: [],
    },
    {
      id: "Quadros",
      nome: "Caixas e Quadros",
      grupo: "familias",
      fam: "Quadros e Caixas",
      tpl: [46, 47, 48, 49, 50],
      cor: "149546",
      tipo: "quadros",
      feat: [
        "Quadros de distribuição de 24 e 36 disjuntores, com obturador",
        "Caixa para CFTV com índice de proteção IP66",
        "Caixinhas de alvenaria empilháveis: até 50% menos espaço no estoque",
        "Antichama conforme NBR IEC 60670-1",
        "Torres de fixação com orifício cônico, que guiam os parafusos e evitam quebra ou espanamento",
        "Porta dos quadros abre pela esquerda ou pela direita",
      ],
      tem: ["Quadros de distribuição", "Caixas CDT", "Caixinhas de alvenaria"],
    },
    {
      id: "Plugues",
      nome: "Pinos e Adaptadores",
      grupo: "familias",
      fam: "Plugues e Adaptadores",
      tpl: [51, 52, 53],
      cor: "149546",
      tipo: "plugues",
      feat: [
        "Pino 20 A Monobloco: a solução mais rápida para ligar 3 aparelhos de 20 A",
        "Pino 3 saídas tipo “T”: não obstrui a tecla ou a tomada do conjunto",
        "Pinos prensa cabo, fêmeas, pino teste de tensão e adaptadores 2P+T",
      ],
      tem: ["Pinos e fêmeas", "Adaptadores", "Pino 3 saídas tipo T"],
    },
    {
      id: "Canaletas",
      nome: "Canaletas",
      grupo: "familias",
      fam: "Canaletas e Conexões",
      tpl: [54, 55, 56],
      cor: "149546",
      tipo: "canaletas",
      feat: [
        "Canaletas fechadas com e sem fita dupla face",
        "Medidas 10x10, 20x10, 40x16 e 50x20 mm",
        "Canaletas semiabertas e abertas, com conexões",
      ],
      tem: ["Canaletas", "Conexões"],
    },
    {
      id: "Iluminacao",
      nome: "Iluminação",
      grupo: "familias",
      fam: "Iluminação e Soquetes",
      tpl: [57, 58, 59],
      cor: "149546",
      tipo: "iluminacao",
      feat: [
        "Fabricados em PP antichama: não quebram",
        "Soquete Pop: tire a capa, torque os fios e pronto",
        "Plafons e luminárias tartaruga",
      ],
      tem: ["Soquetes", "Plafons", "Luminárias"],
    },
    {
      id: "Flex",
      nome: "Linha Flex: extensões e filtros",
      grupo: "familias",
      fam: "Extensões e Filtros",
      tpl: [60, 61, 62],
      cor: "149546",
      tipo: "extensoes",
      feat: [
        "Plugues e tomadas certificados conforme NBR NM 60884-1 e NBR 14136; cabos conforme NBR NM 247-5",
        "Extensões enroláveis, compactas, play e cordões prolongadores",
        "Filtros de linha de 4 e 5 tomadas, com fusível e econômico",
      ],
      tem: ["Extensões", "Tomadas em barra", "Filtros de linha"],
    },
    {
      id: "Sensores",
      nome: "Sensores de presença e relés",
      grupo: "familias",
      fam: "Sensores e Relés",
      tpl: [63],
      cor: "149546",
      tipo: "sensores",
      feat: ["Sensores de sobrepor e de embutir, com lente de 180º ou 360º", "Fotocélula e timer"],
      tem: ["Sensores de presença", "Fotocélulas", "Relés"],
    },
    {
      id: "Acessorios",
      nome: "Acessórios de instalação",
      grupo: "familias",
      fam: "Acessórios de Instalação",
      tpl: [],
      cor: "149546",
      tipo: "acessorios",
      feat: [],
      tem: [],
    },
  ];
  var TR_PUB = {
    balconista: { t: "Balconistas", s: "Atender e indicar o produto certo no balcão", ic: "🛒" },
    lojista: { t: "Lojistas", s: "Mix, exposição, giro e pedido", ic: "🏪" },
    vendedor: { t: "Vendedores externos", s: "Apresentar a ILUMI ao lojista e fechar pedido", ic: "🚗" },
    eletricista: { t: "Eletricistas e instaladores", s: "Instalação, segurança e acabamento", ic: "🔧" },
  };
  /* tecnologias patenteadas: como reconhecer no cadastro e o que dizer para cada público */
  var TR_PAT = [
    {
      id: "monobloco",
      nome: "Sistema Monobloco",
      test: /monobloco/i,
      tpl: 14,
      resumo: "Sistema patenteado de instalação rápida de tomadas duplas e triplas: as tomadas vêm em peça única.",
      passos:
        "Monobloco: soltar 3 parafusos, cabear e apertar. Tradicional: cortar 6 pedaços de cabo, soltar 9 parafusos, cabear o cordão e fazer 6 jumpers.",
      args: {
        balconista: [
          "Mostre a peça única: tomadas duplas e triplas já montadas",
          "São só 3 parafusos: soltar, cabear e apertar",
          "Na instalação tradicional são 9 parafusos e 6 jumpers",
          "Tecnologia patenteada: o cliente não encontra igual no concorrente",
        ],
        lojista: [
          "Tecnologia patenteada: diferencial exclusivo na sua gôndola",
          "Atrai o eletricista, que ganha tempo em cada ponto e volta para comprar",
          "Disponível nas principais linhas de interruptores e tomadas",
          "Use o vídeo do passo a passo no ponto de venda",
        ],
        vendedor: [
          "Abra a visita pela patente: é o que o concorrente não tem",
          "Mostre o vídeo: 3 parafusos contra 9 parafusos e 6 jumpers",
          "Ofereça os conjuntos Monobloco de todas as linhas do lojista",
          "Argumento final: menos tempo de instalação para o cliente dele",
        ],
        eletricista: [
          "Tomadas duplas e triplas em 3 passos: soltar 3 parafusos, cabear e apertar",
          "Sem cortar 6 pedaços de cabo nem fazer 6 jumpers",
          "Menos material e menos tempo em cada ponto",
          "Mais pontos instalados por dia, com o acabamento da linha escolhida",
        ],
      },
    },
    {
      id: "pop",
      nome: "Soquete Pop",
      test: /soquete pop/i,
      tpl: 58,
      resumo: "Soquete patenteado que já vem com os fios (rabicho) para ligação: tire a capa, torque os fios e pronto.",
      passos: "Tire a capa, torque os fios e pronto.",
      args: {
        balconista: [
          "Já vem com os fios (rabicho): o cliente leva pronto para ligar",
          "Instalação em 3 gestos: tire a capa, torque os fios e pronto",
          "Tecnologia patenteada ILUMI",
        ],
        lojista: [
          "Tecnologia patenteada: produto exclusivo no seu mix de iluminação",
          "Opções em pacote, caixa e pote para cada perfil de cliente",
          "Fabricado em PP antichama",
        ],
        vendedor: [
          "Mostre o Soquete Pop funcionando: tire a capa, torque os fios e pronto",
          "Produto patenteado, sem concorrente igual",
          "Ofereça as embalagens de maior volume para quem compra para obra",
        ],
        eletricista: [
          "Já vem com rabicho: menos tempo em cada ponto de luz",
          "Tire a capa, torque os fios e pronto",
          "Fabricado em PP antichama",
        ],
      },
    },
  ];
  function trPatOf(p) {
    var s = (p.n || "") + " " + (p.carac || "");
    return TR_PAT.filter(function (x) {
      return x.test.test(s);
    });
  }
  function trBlocoProds(b) {
    return P.filter(function (p) {
      if (!isActive(p)) return false;
      if (b.linhas) return b.linhas.indexOf(p.linha) >= 0;
      if (b.semLinha) return p.familia === b.fam && !p.linha;
      if (b.fam === "Plugues e Adaptadores") return p.familia === b.fam;
      return p.familia === b.fam && !(p.linha && p.familia === "Interruptores e Tomadas");
    });
  }
  /* pontuação para sugerir os produtos em destaque */
  function trScore(p) {
    var s = 0;
    if (trPatOf(p).length) s += 100;
    if (p.i) s += 30;
    if (p.cs === "link") s += 20;
    if (/^(Conjunto|CJ)/i.test(p.categoria || p.n)) s += 10;
    s += Math.min(30, popScore(STATS[p.c]) * 3);
    if (/ - (PCT|CX|POTE)/i.test(p.n)) s -= 25;
    return s;
  }
  function trSugeridos(b, n) {
    return trBlocoProds(b)
      .slice()
      .sort(function (a, c) {
        return trScore(c) - trScore(a) || ncmp(a.c, c.c);
      })
      .slice(0, n || 8);
  }

  /* ---------- desenho dos slides novos ---------- */
  var TRC = { g: "23A802", g2: "149546", dk: "0F1411", dk2: "1A211C", w: "FFFFFF", mut: "C9D6CC", y: "F5B800" };
  function trCpl(w, sz) {
    return Math.max(6, Math.floor((w * 72) / (sz * 0.56)));
  }
  function trLines(t, w, sz) {
    var c = trCpl(w, sz),
      n = 0;
    String(t || "")
      .split("\n")
      .forEach(function (par) {
        var words = par.split(/\s+/),
          l = 0,
          k = 1;
        words.forEach(function (x) {
          if (l && l + 1 + x.length > c) {
            k++;
            l = x.length;
          } else l += (l ? 1 : 0) + x.length;
        });
        n += k;
      });
    return n;
  }
  function trTH(t, w, sz, ls) {
    return (trLines(t, w, sz) * sz * (ls || 1.12)) / 72;
  }
  function trFitSz(t, w, h, sz, min) {
    while (sz > min && trTH(t, w, sz) > h) sz -= 1;
    return sz;
  }
  function trBase(M, bg, title, tag, tagCol) {
    var s = new TreSlide(M, bg || "image2.png");
    s.logo(/image(6|47)\./.test(bg || ""));
    s.text(1.125, 0.42, 13.6, 0.8, {
      t: String(title).toUpperCase(),
      sz: trFitSz(String(title).toUpperCase(), 13.6, 0.8, 41, 26),
      b: true,
      spc: -150,
    });
    if (tag) {
      var tw = Math.min(9, 0.35 + String(tag).length * 0.17);
      s.rect(1.125, 1.32, tw, 0.5, { fill: tagCol || TRC.g });
      s.text(1.125, 1.32, tw, 0.5, { t: String(tag).toUpperCase(), sz: 17, b: true, algn: "ctr" }, { anchor: "ctr" });
    }
    return s;
  }
  /* cartão com título e tópicos */
  function trCard(s, x, y, w, h, title, items, o) {
    o = o || {};
    s.rect(x, y, w, h, { fill: o.fill || TRC.dk2, alpha: o.alpha != null ? o.alpha : 88, r: 0.12 });
    var yy = y + 0.3;
    if (title) {
      s.text(x + 0.35, yy, w - 0.7, 0.7, { t: title.toUpperCase(), sz: 24, b: true, c: o.tc || TRC.g }, {});
      yy += 0.85;
    }
    var avail = y + h - 0.3 - yy,
      sz = o.sz || 24,
      txt = items.join("\n");
    while (sz > 16 && trTH(txt, w - 1.05, sz, 1.15) + (items.length * sz * 0.5) / 72 > avail) sz--;
    var it = items.slice();
    while (it.length > 1 && trTH(it.join("\n"), w - 1.05, sz, 1.15) + (it.length * sz * 0.5) / 72 > avail) it.pop();
    s.text(
      x + 0.35,
      yy,
      w - 0.7,
      avail,
      it.map(function (t) {
        return { t: t, bullet: true, sz: sz, after: sz * 0.5, c: o.c || TRC.w };
      }),
      { ls: 1.08 },
    );
  }
  function trPub(a) {
    return TR_PUB[a] || TR_PUB.balconista;
  }

  /* agenda */
  function trSlAgenda(M, X) {
    var s = trBase(M, "image6.png", "Neste treinamento", "Para " + trPub(X.pub).t, TRC.dk);
    var L = X.blocos,
      cols = L.length > 6 ? 2 : 1,
      rows = Math.ceil(L.length / cols),
      rh = Math.min(1.25, 7.8 / rows),
      cw = cols === 2 ? 5.3 : 8.2;
    L.forEach(function (b, i) {
      var c = Math.floor(i / rows),
        r = i % rows,
        x = 1.125 + c * (cw + 0.35),
        y = 2.45 + r * rh;
      s.rect(x, y, cw, rh - 0.18, { fill: b.cor, r: 0.08 });
      s.text(
        x + 0.3,
        y,
        cw - 0.6,
        rh - 0.18,
        {
          runs: [
            { t: b.nome.toUpperCase(), b: true, sz: cols === 2 ? 20 : 26 },
            {
              t: "   " + b.items.length + (b.items.length === 1 ? " produto" : " produtos"),
              sz: cols === 2 ? 15 : 19,
              c: "E8F0EA",
            },
          ],
        },
        { anchor: "ctr" },
      );
    });
    var x = cols === 2 ? 13 : 10.2,
      w = TRE_W - 1.125 - x;
    trCard(s, x, 2.45, w, 7.8, "O que você vai aprender", X.aprender, { fill: TRC.dk, alpha: 80, sz: 26 });
    s.notes =
      "Apresente o roteiro para " +
      trPub(X.pub).t.toLowerCase() +
      ": " +
      L.map(function (b) {
        return b.nome;
      }).join(", ") +
      ".";
    return s;
  }
  /* tecnologias patenteadas */
  function trSlPatentes(M, X, pats) {
    var s = trBase(M, "image2.png", "Tecnologias patenteadas ILUMI", "Exclusivo ILUMI", TRC.y);
    var n = pats.length,
      gap = 0.4,
      w = (TRE_W - 2.25 - gap * (n - 1)) / n,
      y = 2.3,
      h = 8.2;
    pats.forEach(function (pt, i) {
      var x = 1.125 + i * (w + gap);
      s.rect(x, y, w, h, { fill: TRC.g2, r: 0.1 });
      var ph = pt.foto,
        pw = Math.min(3.2, w * 0.36);
      s.rect(x + w - pw - 0.35, y + 0.35, pw, pw, { fill: "FFFFFF", r: 0.1 });
      if (ph) s.fit(x + w - pw - 0.35, y + 0.35, pw, pw, ph, 0.15);
      s.rect(x + 0.35, y + 0.4, 1.55, 0.42, { fill: TRC.y });
      s.text(
        x + 0.35,
        y + 0.4,
        1.55,
        0.42,
        { t: "PATENTE", sz: 14, b: true, c: "1A1A1A", algn: "ctr" },
        { anchor: "ctr" },
      );
      s.text(
        x + 0.35,
        y + 1.0,
        w - pw - 1,
        1.2,
        { t: pt.nome.toUpperCase(), sz: trFitSz(pt.nome.toUpperCase(), w - pw - 1, 1.2, 34, 22), b: true },
        {},
      );
      var rs = pt.resumo;
      s.text(x + 0.35, y + 2.2, w - pw - 1, 1.6, { t: rs, sz: trFitSz(rs, w - pw - 1, 1.5, 22, 15), c: "F2F7F3" }, {});
      var ty = y + Math.max(2.35 + trTH(rs, w - pw - 1, trFitSz(rs, w - pw - 1, 1.5, 22, 15)), pw + 0.7);
      trCard(s, x + 0.35, ty, w - 0.7, y + h - 0.35 - ty, "Para " + trPub(X.pub).t, pt.args[X.pub] || [], {
        fill: TRC.dk,
        alpha: 75,
        tc: TRC.y,
        sz: 22,
      });
    });
    s.notes = pats
      .map(function (pt) {
        return (
          pt.nome +
          ": " +
          pt.resumo +
          " " +
          pt.passos +
          "\nArgumentos para " +
          trPub(X.pub).t.toLowerCase() +
          ": " +
          (pt.args[X.pub] || []).join("; ") +
          "."
        );
      })
      .join("\n\n");
    return s;
  }
  /* como vender o bloco (argumentos diferentes por público) */
  function trArgs(b, X) {
    var it = b.items,
      pub = X.pub,
      pats = {},
      nc = 0,
      cats = {},
      corr = {},
      aplic = [];
    b.all.forEach(function (p) {
      trPatOf(p).forEach(function (x) {
        pats[x.nome] = 1;
      });
      if (p.cs === "link" && p.cm) nc++;
      if (p.categoria) cats[p.categoria] = (cats[p.categoria] || 0) + 1;
      var m = /Corrente nominal:\s*([^\n]+)/i.exec(p.carac || "");
      if (m) corr[m[1].trim()] = 1;
    });
    it.forEach(function (t) {
      var a = trFirst(t.aplic);
      if (a && aplic.indexOf(a) < 0) aplic.push(a);
    });
    var pl = Object.keys(pats),
      pct = b.all.length ? Math.round((nc / b.all.length) * 100) : 0,
      cl = Object.keys(cats)
        .sort(function (a, c) {
          return cats[c] - cats[a];
        })
        .slice(0, 3)
        .map(function (k) {
          return k + " (" + cats[k] + ")";
        });
    var certTxt = nc ? nc + " de " + b.all.length + " itens com certificado INMETRO" + (pct >= 95 ? "" : "") : "",
      patTxt = pl.length ? "Tecnologia patenteada: " + pl.join(" e ") : "";
    var Q =
      {
        linha: [
          "Qual a cor e o acabamento do ambiente?",
          "A caixa é 4x2 ou 4x4?",
          "Quantas tomadas e interruptores no ponto? 10 A ou 20 A?",
        ],
        plugues: [
          "Qual aparelho vai ligar? 10 A ou 20 A?",
          "O plugue do aparelho tem pino terra?",
          "Quantos aparelhos precisa ligar no mesmo ponto?",
        ],
        extensoes: [
          "Quantos aparelhos e de qual potência?",
          "Qual comprimento de cabo precisa?",
          "Precisa de proteção (filtro de linha)?",
        ],
        quadros: [
          "Quantos disjuntores vai usar?",
          "Instalação de embutir ou de sobrepor?",
          "É para casa, comércio ou indústria?",
        ],
        canaletas: ["Quantos cabos vão passar?", "A parede permite fita dupla face?", "Precisa de curvas e conexões?"],
        iluminacao: ["Que lâmpada vai usar?", "Área interna ou externa?", "Prefere já com fios (rabicho)?"],
        sensores: [
          "Onde vai instalar: parede, teto ou área externa?",
          "Precisa de timer ou fotocélula?",
          "O ambiente é um corredor longo?",
        ],
        acessorios: [
          "Para que o cliente vai usar?",
          "Qual a quantidade? Há embalagens maiores",
          "Precisa de algo para completar a instalação?",
        ],
      }[b.tipo] || [];
    var feat = b.feat.length
      ? b.feat
      : it
          .map(function (t) {
            return t.feats[0];
          })
          .filter(Boolean)
          .slice(0, 3);
    var cols;
    if (pub === "balconista")
      cols = [
        ["O que mostrar", feat.slice(0, 3).concat(patTxt ? [patTxt] : [])],
        [
          "Para quem indicar",
          aplic.slice(0, 3).length ? aplic.slice(0, 3) : ["Consulte “Indicado para” em cada produto"],
        ],
        ["Pergunte ao cliente", Q],
      ];
    else if (pub === "lojista")
      cols = [
        [
          "Por que ter na loja",
          [patTxt, certTxt, b.all.length + " itens no portfólio"].filter(Boolean).concat(feat.slice(0, 1)),
        ],
        [
          "Como expor",
          b.tipo === "linha"
            ? [
                "Organize por linha e por cor",
                "Conjuntos montados ao lado de placas e módulos",
                "Destaque os itens patenteados e o QR Code 3D",
              ]
            : [
                "Agrupe por tipo e por tamanho",
                "Deixe os itens de maior giro à altura dos olhos",
                "Destaque os lançamentos e itens patenteados",
              ].filter(function (x, i) {
                return i < 2 || pl.length;
              }),
        ],
        ["O que não pode faltar", cl.length ? cl : b.tem],
      ];
    else if (pub === "vendedor")
      cols = [
        [
          "Abra a conversa com",
          [patTxt || feat[0]]
            .concat(b.qr ? ["Mostre a peça em 3D pelo QR Code"] : [])
            .concat(feat.slice(patTxt ? 0 : 1, 2))
            .filter(Boolean),
        ],
        ["Mostre na visita", feat.slice(0, 3).concat(b.tem.length ? ["Linha completa: " + b.tem.join(", ")] : [])],
        [
          "Se o lojista disser…",
          [
            "“Já trabalho com outra marca”: mostre " +
              (pl.length ? "a tecnologia patenteada " + pl[0] : "os diferenciais da " + b.nome),
            "“Não tenho espaço”: comece por " + (cl[0] || "os itens de maior giro"),
            "“E a qualidade?”: " + (certTxt ? certTxt + ", " : "") + "fábrica com ISO 9001:2015",
          ],
        ],
      ];
    else
      cols = [
        [
          "Instalação",
          feat
            .filter(function (f) {
              return /instala|fixa|parafus|módul|suporte|remo|abas|caixa|torque|fio/i.test(f);
            })
            .slice(0, 3)
            .concat(
              pl.indexOf("Sistema Monobloco") >= 0 ? ["Monobloco: só 3 parafusos para soltar, cabear e apertar"] : [],
            )
            .concat(pl.indexOf("Soquete Pop") >= 0 ? ["Soquete Pop: tire a capa, torque os fios e pronto"] : []),
        ],
        [
          "Segurança",
          [
            certTxt,
            b.tipo === "linha" || b.tipo === "plugues" || b.tipo === "extensoes"
              ? "Contato terra: obrigatório desde 2011, reduz o risco de choque"
              : "",
            feat.filter(function (f) {
              return /antichama|IP\d|NBR|certific/i.test(f);
            })[0] || "",
          ].filter(Boolean),
        ],
        [
          "Dados técnicos",
          [
            Object.keys(corr).length ? "Corrente: " + Object.keys(corr).slice(0, 4).join(", ") : "",
            "Tensão nominal: 250 V~",
            cl.length ? "Itens: " + cl.join(", ") : "",
          ].filter(Boolean),
        ],
      ];
    cols.forEach(function (c) {
      if (!c[1].length) c[1] = feat.slice(0, 2).length ? feat.slice(0, 2) : ["Veja os produtos em destaque a seguir"];
    });
    return cols;
  }
  function trSlComo(M, X, b) {
    var s = trBase(
      M,
      "image6.png",
      "Como vender: " + b.nome,
      "Para " + trPub(X.pub).t,
      b.cor === "149546" ? TRC.dk : b.cor,
    );
    var cols = trArgs(b, X),
      gap = 0.35,
      w = (TRE_W - 2.25 - gap * 2) / 3;
    cols.forEach(function (c, i) {
      trCard(s, 1.125 + i * (w + gap), 2.35, w, 7.9, c[0], c[1], { fill: TRC.dk, alpha: 82 });
    });
    s.notes =
      "Como vender " +
      b.nome +
      " para " +
      trPub(X.pub).t.toLowerCase() +
      ":\n" +
      cols
        .map(function (c) {
          return c[0] + ": " + c[1].join("; ");
        })
        .join("\n");
    return s;
  }
  /* produtos em destaque: 4 por slide */
  function trSlProdutos(M, X, b, list, pg, npg) {
    var s = trBase(
      M,
      "image2.png",
      b.nome + " · produtos em destaque" + (npg > 1 ? " (" + pg + "/" + npg + ")" : ""),
      "Para " + trPub(X.pub).t,
      b.cor === "149546" ? TRC.g2 : b.cor,
    );
    var gap = 0.32,
      w = (TRE_W - 2.25 - gap * 3) / 4,
      y = 2.3,
      ph = 3.7,
      notes = [];
    list.forEach(function (t, i) {
      var x = 1.125 + i * (w + gap),
        p = t.raw;
      s.rect(x, y, w, 8.25, { fill: TRC.dk2, alpha: 92, r: 0.08 });
      s.rect(x + 0.18, y + 0.18, w - 0.36, ph, { fill: "FFFFFF", r: 0.08 });
      if (X.photos[t.c]) s.fit(x + 0.18, y + 0.18, w - 0.36, ph, X.photos[t.c], 0.2);
      else
        s.text(
          x + 0.18,
          y + 0.18,
          w - 0.36,
          ph,
          { t: "Foto no catálogo", sz: 13, c: "8A968E", algn: "ctr" },
          { anchor: "ctr" },
        );
      var bx = x + 0.3,
        by = y + 0.3;
      t.pats.forEach(function (pt) {
        s.rect(bx, by, 1.45, 0.36, { fill: TRC.y });
        s.text(bx, by, 1.45, 0.36, { t: "PATENTE", sz: 12, b: true, c: "1A1A1A", algn: "ctr" }, { anchor: "ctr" });
        by += 0.44;
      });
      var cy = y + ph + 0.38,
        cw = Math.min(w - 0.6, 0.4 + String(t.c).length * 0.2);
      s.rect(x + 0.3, cy, cw, 0.44, { fill: b.cor === "149546" ? TRC.g : b.cor });
      s.text(x + 0.3, cy, cw, 0.44, { t: t.c, sz: 17, b: true, algn: "ctr" }, { anchor: "ctr" });
      if (t.cert) {
        s.rect(x + 0.3 + cw + 0.15, cy, 1.55, 0.44, { fill: "FFFFFF" });
        s.text(
          x + 0.3 + cw + 0.15,
          cy,
          1.55,
          0.44,
          { t: "INMETRO", sz: 13, b: true, c: "1A3D25", algn: "ctr" },
          { anchor: "ctr" },
        );
      }
      var ny = cy + 0.62,
        nm = t.n.toUpperCase(),
        nsz = trFitSz(nm, w - 0.6, 1.1, 21, 14);
      s.text(x + 0.3, ny, w - 0.6, 1.35, { t: nm, sz: nsz, b: true }, {});
      var ly = ny + Math.min(1.45, trTH(nm, w - 0.6, nsz) * 1.15) + 0.25,
        line = trLinhaPub(t, X),
        avail = y + 8.25 - 0.3 - ly;
      var lsz = 17,
        lt = line
          .map(function (l) {
            return l[0] + " " + l[1];
          })
          .join("\n");
      while (lsz > 13 && trTH(lt, w - 0.6, lsz, 1.1) + line.length * 0.1 > avail) lsz--;
      s.text(
        x + 0.3,
        ly,
        w - 0.6,
        avail,
        line.map(function (l) {
          return {
            runs: [
              { t: l[0] + " ", b: true, c: TRC.g, sz: lsz },
              { t: l[1], sz: lsz, c: "E6EEE8" },
            ],
            after: 7,
          };
        }),
        { ls: 1.08 },
      );
      notes.push(
        t.c +
          " - " +
          t.n +
          ". " +
          (t.desc || "") +
          (t.aplic ? " Indique para: " + t.aplic : "") +
          (t.pats.length
            ? " Tecnologia patenteada: " +
              t.pats
                .map(function (x) {
                  return x.nome;
                })
                .join(", ") +
              "."
            : "") +
          (t.cert ? " Certificado INMETRO " + t.cert + "." : "") +
          (X.ai && X.ai.produtos && X.ai.produtos[t.c] ? " Dica (IA, revisar): " + X.ai.produtos[t.c] : ""),
      );
    });
    s.notes = notes.join("\n\n");
    return s;
  }
  function trLinhaPub(t, X) {
    var out = [],
      ks = trKeySpecs(t, 3),
      ai = X.ai && X.ai.produtos && X.ai.produtos[t.c];
    var spec = ks
      .filter(function (k) {
        return /Corrente|Tensão|Potência|Configuração/.test(k[0]);
      })
      .slice(0, 2)
      .map(function (k) {
        return k[1];
      })
      .join(" · ");
    if (X.pub === "balconista") {
      if (t.aplic) out.push(["Indique para:", trClip(t.aplic, 95)]);
      if (spec) out.push(["Dados:", spec]);
    } else if (X.pub === "lojista") {
      out.push(["Venda:", t.venda || "unidade"]);
      if (t.master) out.push(["Caixa master:", t.master + " un."]);
      if (t.ean) out.push(["EAN:", t.ean]);
    } else if (X.pub === "vendedor") {
      out.push(["Destaque:", trClip(t.pats.length ? t.pats[0].resumo : t.feats[0] || t.desc, 95)]);
      if (spec) out.push(["Dados:", spec]);
    } else {
      if (spec) out.push(["Dados:", spec]);
      var f = t.feats.filter(function (x) {
        return !/^Linha\b/i.test(x);
      });
      if (f[0]) out.push(["Destaque:", trClip(f.slice(0, 2).join("; "), 95)]);
    }
    if (ai) out.push(["Dica:", trClip(ai, 110)]);
    return out;
  }
  /* dados para pedido (lojista e vendedor) */
  function trSlPedido(M, X, rows, pg, npg) {
    var s = trBase(
      M,
      "image2.png",
      "Dados para pedido" + (npg > 1 ? " (" + pg + "/" + npg + ")" : ""),
      "Código, embalagem e caixa master",
      TRC.g2,
    );
    var cols = [
        ["Código", 2.2],
        ["Produto", 7.35],
        ["Embalagem de venda", 3.4],
        ["Caixa master", 2.1],
        ["EAN", 2.7],
      ],
      x0 = 1.125,
      y = 2.3,
      rh = 0.74;
    var x = x0;
    s.rect(x0, y, 17.75, rh, { fill: TRC.g2 });
    cols.forEach(function (c) {
      s.text(x + 0.15, y, c[1] - 0.3, rh, { t: c[0].toUpperCase(), sz: 16, b: true }, { anchor: "ctr" });
      x += c[1];
    });
    rows.forEach(function (t, i) {
      var yy = y + rh * (i + 1);
      s.rect(x0, yy, 17.75, rh, { fill: i % 2 ? "1F2722" : "141A16", alpha: 92 });
      var v = [t.c, trClip(t.n, 58), t.venda || "Unidade", t.master ? t.master + " un." : "-", t.ean || "-"],
        xx = x0;
      cols.forEach(function (c, k) {
        s.text(xx + 0.15, yy, c[1] - 0.3, rh, { t: v[k], sz: k === 1 ? 16 : 17, b: k === 0 }, { anchor: "ctr" });
        xx += c[1];
      });
    });
    s.notes =
      "Tabela de consulta para o pedido: código, embalagem de venda, quantidade por caixa master e código de barras.";
    return s;
  }
  /* certificação */
  function trSlCert(M, X, ts) {
    var cert = ts.filter(function (t) {
        return t.cert;
      }),
      by = {};
    cert.forEach(function (t) {
      (by[t.cert] = by[t.cert] || []).push(t);
    });
    var s = trBase(M, "image6.png", "Certificação INMETRO", "Segurança comprovada", TRC.dk);
    s.rect(1.125, 2.35, 6.2, 7.9, { fill: TRC.dk, alpha: 82, r: 0.12 });
    s.text(1.5, 2.75, 5.5, 1.6, { t: cert.length + " de " + ts.length, sz: 60, b: true, c: TRC.g }, {});
    s.text(
      1.5,
      4.35,
      5.5,
      1.4,
      { t: "produtos em destaque neste treinamento têm certificado INMETRO.", sz: 24, c: "FFFFFF" },
      {},
    );
    var msg = {
      balconista: "Mostre o selo INMETRO na embalagem: é a garantia de segurança que o cliente procura.",
      lojista:
        "Interruptores, tomadas, plugues, adaptadores, USB e extensões têm certificação obrigatória: venda com tranquilidade.",
      vendedor: "Use a certificação e o ISO 9001:2015 da fábrica para responder às dúvidas sobre qualidade.",
      eletricista:
        "Produtos certificados conforme as normas brasileiras (NBR 14136 e NBR NM 60884-1): instalação segura.",
    }[X.pub];
    s.text(1.5, 6.1, 5.5, 3.9, { t: msg, sz: trFitSz(msg, 5.5, 3.8, 22, 16), c: "D7E4DA" }, {});
    var keys = Object.keys(by).slice(0, 9),
      y = 2.35;
    s.rect(7.7, y, 11.18, 7.9, { fill: TRC.dk, alpha: 82, r: 0.12 });
    s.text(8.05, y + 0.25, 10.5, 0.6, { t: "CERTIFICADOS", sz: 24, b: true, c: TRC.g }, {});
    keys.forEach(function (k, i) {
      var yy = y + 0.95 + i * 0.76,
        l = by[k];
      s.text(8.05, yy, 3.1, 0.66, { t: k, sz: 20, b: true }, { anchor: "ctr" });
      s.text(
        11.2,
        yy,
        7.4,
        0.66,
        {
          t:
            trClip(
              l
                .map(function (t) {
                  return t.c;
                })
                .join(", "),
              34,
            ) +
            " · " +
            trClip(l[0].n, 30),
          sz: 16,
          c: "D7E4DA",
        },
        { anchor: "ctr" },
      );
    });
    if (Object.keys(by).length > keys.length)
      s.text(
        8.05,
        y + 7.3,
        10.5,
        0.4,
        {
          t: "+ " + (Object.keys(by).length - keys.length) + " certificados: consulte no catálogo ILUMI",
          sz: 13,
          c: TRC.mut,
        },
        {},
      );
    s.notes = "Certificação: " + cert.length + " de " + ts.length + " produtos com certificado INMETRO. " + msg;
    return s;
  }
  /* teste rápido */
  function trSlQuiz(M, X, q, i, n) {
    var s = trBase(
      M,
      "image2.png",
      "Teste rápido · pergunta " + (i + 1) + " de " + n,
      "Responda antes de ver o gabarito",
      TRC.g2,
    );
    s.text(1.125, 2.4, 17.75, 2.1, { t: q.pergunta, sz: trFitSz(q.pergunta, 17.75, 2, 34, 22), b: true }, {});
    q.opcoes.slice(0, 3).forEach(function (o, k) {
      var y = 4.8 + k * 1.75;
      s.rect(1.125, y, 17.75, 1.45, { fill: TRC.dk2, alpha: 92, r: 0.08 });
      s.rect(1.45, y + 0.3, 0.85, 0.85, { fill: TRC.g, shape: "ellipse" });
      s.text(1.45, y + 0.3, 0.85, 0.85, { t: "ABC"[k], sz: 24, b: true, algn: "ctr" }, { anchor: "ctr" });
      s.text(2.65, y, 15.9, 1.45, { t: o, sz: trFitSz(o, 15.9, 1.3, 24, 16) }, { anchor: "ctr" });
    });
    s.notes = "Resposta: " + "ABC"[q.correta] + ") " + q.opcoes[q.correta] + "\n" + (q.explicacao || "");
    return s;
  }
  function trSlGabarito(M, X, qs) {
    var s = trBase(M, "image6.png", "Gabarito", "Teste rápido", TRC.dk);
    s.rect(1.125, 2.35, 17.75, 7.9, { fill: TRC.dk, alpha: 82, r: 0.12 });
    var y = 2.7,
      h = 7.2 / qs.length;
    qs.forEach(function (q, i) {
      s.text(
        1.5,
        y + i * h,
        17,
        h,
        [
          {
            runs: [
              { t: i + 1 + ".  " + "ABC"[q.correta] + ") ", b: true, c: TRC.g, sz: 20 },
              { t: q.opcoes[q.correta], b: true, sz: 20 },
            ],
          },
          { t: trClip(q.explicacao || "", 150), sz: 17, c: "D7E4DA" },
        ],
        {},
      );
    });
    return s;
  }
  /* checklist final do público */
  function trSlCheck(M, X) {
    var L = {
      balconista: [
        "Pergunte onde o produto vai ser instalado ou usado",
        "Confirme corrente (10 A ou 20 A) e tensão",
        "Combine linha e cor com o que o cliente já tem",
        "Ofereça o que completa a instalação: placa, módulo, caixa ou acessório",
        "Mostre o selo INMETRO e a tecnologia patenteada",
      ],
      lojista: [
        "Organize a exposição por linha e por cor",
        "Deixe os itens patenteados em destaque",
        "Acompanhe o giro e reponha pela caixa master",
        "Use o catálogo ILUMI para fotos, fichas e certificados",
        "Treine a equipe do balcão com este material",
      ],
      vendedor: [
        "Abra a visita pela tecnologia patenteada e pelos lançamentos",
        "Leve o vídeo do Monobloco e o QR Code 3D das linhas",
        "Confira o mix atual do lojista e mostre o que falta",
        "Feche o pedido com código, embalagem e caixa master",
        "Deixe o catálogo ILUMI com o lojista e o balcão",
      ],
      eletricista: [
        "Confira a caixa (4x2 ou 4x4) antes de escolher a linha",
        "Respeite a corrente e a tensão de cada ponto",
        "Use tomadas com contato terra",
        "Em pontos de 2 e 3 tomadas, use conjuntos Monobloco",
        "Consulte fichas e certificados no catálogo ILUMI",
      ],
    }[X.pub];
    var s = trBase(M, "image6.png", "Checklist", "Para " + trPub(X.pub).t, TRC.dk);
    L.forEach(function (t, i) {
      var y = 2.5 + i * 1.5;
      s.rect(1.125, y, 17.75, 1.2, { fill: TRC.dk, alpha: 80, r: 0.08 });
      s.rect(1.45, y + 0.22, 0.76, 0.76, { fill: TRC.g, shape: "ellipse" });
      s.text(1.45, y + 0.22, 0.76, 0.76, { t: "✓", sz: 24, b: true, algn: "ctr" }, { anchor: "ctr" });
      s.text(2.6, y, 15.9, 1.2, { t: t, sz: 26, b: true }, { anchor: "ctr" });
    });
    s.notes = "Feche com o checklist para " + trPub(X.pub).t.toLowerCase() + ".";
    return s;
  }
  /* abertura de bloco sem slides no modelo */
  function trSlAbertura(M, X, b) {
    var s = trBase(M, "image6.png", b.nome, b.all.length + " itens no portfólio", b.cor === "149546" ? TRC.dk : b.cor);
    b.items.slice(0, 5).forEach(function (t, i) {
      var x = 1.125 + i * 3.6;
      s.rect(x, 3.2, 3.3, 3.3, { fill: "FFFFFF", r: 0.1 });
      if (X.photos[t.c]) s.fit(x, 3.2, 3.3, 3.3, X.photos[t.c], 0.25);
    });
    s.notes = "Apresente " + b.nome + ": " + b.all.length + " itens.";
    return s;
  }

  /* ---------- plano completo ---------- */
  function trPlan(M, X) {
    var plan = [],
      pub = X.pub,
      used = {};
    function tpl(n, notes) {
      plan.push({ tpl: n, notes: notes || "" });
      used[n] = 1;
    }
    tpl(1, "Treinamento de produtos ILUMI para " + trPub(pub).t.toLowerCase() + ".");
    plan.push({ gen: trSlAgenda(M, X) });
    if (X.inst)
      [2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12].forEach(function (n) {
        tpl(n);
      });
    var pats = TR_PAT.filter(function (pt) {
      return X.blocos.some(function (b) {
        return b.items.some(function (t) {
          return t.pats.indexOf(pt) >= 0;
        });
      });
    });
    pats.forEach(function (pt) {
      var r = null;
      X.blocos.forEach(function (b) {
        b.items.forEach(function (t) {
          if (!r && t.pats.indexOf(pt) >= 0 && X.photos[t.c]) r = X.photos[t.c];
        });
      });
      pt.foto = r;
    });
    if (pats.length) plan.push({ gen: trSlPatentes(M, X, pats) });
    tpl(13, "Agora vamos conhecer as linhas e famílias escolhidas para este treinamento.");
    X.blocos.forEach(function (b) {
      var mono = b.items.some(function (t) {
        return t.pats.some(function (x) {
          return x.id === "monobloco";
        });
      });
      if (mono && !used[14] && b.grupo === "linhas")
        tpl(
          14,
          "Sistema Monobloco (patenteado): " +
            TR_PAT[0].passos +
            "\nPara " +
            trPub(pub).t.toLowerCase() +
            ": " +
            TR_PAT[0].args[pub].join("; ") +
            ".",
        );
      if (b.tpl.length)
        b.tpl.forEach(function (n, i) {
          tpl(n, i === 0 ? b.nome + (b.feat.length ? ": " + b.feat.join("; ") + "." : "") : "");
        });
      else plan.push({ gen: trSlAbertura(M, X, b) });
      plan.push({ gen: trSlComo(M, X, b) });
      var np = Math.ceil(b.items.length / 4);
      for (var k = 0; k < np; k++)
        plan.push({ gen: trSlProdutos(M, X, b, b.items.slice(k * 4, k * 4 + 4), k + 1, np) });
    });
    var ts = [];
    X.blocos.forEach(function (b) {
      ts = ts.concat(b.items);
    });
    if (pub === "lojista" || pub === "vendedor") {
      var PR = 10,
        npp = Math.ceil(ts.length / PR);
      for (var k = 0; k < npp; k++) plan.push({ gen: trSlPedido(M, X, ts.slice(k * PR, k * PR + PR), k + 1, npp) });
    }
    if (
      ts.some(function (t) {
        return t.cert;
      })
    )
      plan.push({ gen: trSlCert(M, X, ts) });
    if (pub === "balconista" || pub === "vendedor" || pub === "eletricista") {
      var qs = (X.ai && X.ai.quiz && X.ai.quiz.length ? X.ai.quiz : trQuiz(ts, 4)).slice(0, 4);
      if (
        pats.some(function (p) {
          return p.id === "monobloco";
        }) &&
        !(X.ai && X.ai.quiz && X.ai.quiz.length)
      )
        qs.unshift({
          pergunta: "Quantos parafusos é preciso soltar para instalar um conjunto Monobloco?",
          opcoes: ["9 parafusos", "3 parafusos", "6 parafusos"],
          correta: 1,
          explicacao:
            "No Monobloco são só 3 parafusos: soltar, cabear e apertar. Na instalação tradicional são 9 parafusos e 6 jumpers.",
        });
      qs = qs.slice(0, 4);
      qs.forEach(function (q, i) {
        plan.push({ gen: trSlQuiz(M, X, q, i, qs.length) });
      });
      if (qs.length) plan.push({ gen: trSlGabarito(M, X, qs) });
    }
    plan.push({ gen: trSlCheck(M, X) });
    tpl(64, "Obrigado! Lembre que o catálogo ILUMI tem fotos, fichas técnicas e certificados de todos os produtos.");
    return plan;
  }

  /* ===================== aba Treinamento ===================== */
  var SAMPLE = null,
    TRS = { b: [], sel: {}, inst: true, ia: false, all: {} },
    TR_MODEL = null;
  try {
    var _t = LS.get("bp_trs", null);
    if (_t && typeof _t === "object") TRS = Object.assign(TRS, _t);
  } catch (e) {}
  function trSave() {
    LS.set("bp_trs", TRS);
  }
  function trBloco(id) {
    return TR_BLOCOS.filter(function (b) {
      return b.id === id;
    })[0];
  }
  function trBlocoInfo(b) {
    var all = trBlocoProds(b),
      pat = {},
      nc = 0;
    all.forEach(function (p) {
      trPatOf(p).forEach(function (x) {
        pat[x.nome] = 1;
      });
      if (p.cs === "link") nc++;
    });
    return { all: all, pat: Object.keys(pat), nc: nc };
  }
  function trChosen(b) {
    var all = trBlocoProds(b),
      ok = {};
    all.forEach(function (p) {
      ok[p.c] = 1;
    });
    if (!TRS.sel[b.id])
      TRS.sel[b.id] = trSugeridos(b, 8).map(function (p) {
        return p.c;
      });
    return TRS.sel[b.id]
      .filter(function (c) {
        return ok[c];
      })
      .map(function (c) {
        return BY.get(c);
      })
      .filter(Boolean);
  }
  function renderTreino() {
    var tile = function (b) {
      var inf = trBlocoInfo(b);
      if (!inf.all.length) return "";
      var on = TRS.b.indexOf(b.id) >= 0,
        vid = b.tpl.some(function (n) {
          return [15, 20, 25, 30, 35, 39].indexOf(n) >= 0;
        });
      return (
        '<button class="trb" data-act="trb" data-v="' +
        esc(b.id) +
        '" aria-pressed="' +
        on +
        '" style="--lc:#' +
        b.cor +
        '"><span class="trb-h"><i class="dot"></i><b>' +
        esc(b.nome) +
        "</b>" +
        ic(on ? "check" : "plus") +
        "</span>" +
        '<span class="trb-t">' +
        inf.all.length +
        " itens" +
        (b.tpl.length
          ? " · " + b.tpl.length + (b.tpl.length === 1 ? " slide" : " slides") + " do treinamento oficial"
          : "") +
        '</span><span class="tags">' +
        (inf.pat.length ? '<span class="tag pat">Patente: ' + esc(inf.pat.join(", ")) + "</span>" : "") +
        (vid ? '<span class="tag">Vídeo</span>' : "") +
        (b.qr ? '<span class="tag">3D</span>' : "") +
        (inf.nc ? '<span class="tag ok">' + inf.nc + " com INMETRO</span>" : "") +
        "</span></button>"
      );
    };
    var chosen = TR_BLOCOS.filter(function (b) {
      return TRS.b.indexOf(b.id) >= 0;
    });
    var lists = chosen
      .map(function (b) {
        var all = trBlocoProds(b)
            .slice()
            .sort(function (a, c) {
              return trScore(c) - trScore(a) || ncmp(a.c, c.c);
            }),
          sel = trChosen(b).map(function (p) {
            return p.c;
          }),
          show = TRS.all[b.id] ? all : all.slice(0, 12);
        if (!TRS.all[b.id])
          sel.forEach(function (c) {
            if (
              show.every(function (p) {
                return p.c !== c;
              })
            ) {
              var p = BY.get(c);
              if (p) show.push(p);
            }
          });
        return (
          '<details class="trl" open style="--lc:#' +
          b.cor +
          '"><summary><i class="dot"></i><b>' +
          esc(b.nome) +
          "</b><span>" +
          sel.length +
          " de " +
          all.length +
          ' produtos em destaque</span></summary><div class="trrows">' +
          show
            .map(function (p) {
              var on = sel.indexOf(p.c) >= 0,
                pt = trPatOf(p);
              return (
                '<label class="trr' +
                (on ? " on" : "") +
                '"><input type="checkbox" data-trp="' +
                esc(b.id) +
                '" value="' +
                esc(p.c) +
                '"' +
                (on ? " checked" : "") +
                '><span class="th">' +
                imgHtml(p) +
                '</span><span class="tx"><b>' +
                esc(p.c) +
                (pt.length ? ' <span class="tag pat">Patente</span>' : "") +
                (p.cs === "link" ? ' <span class="tag ok">INMETRO</span>' : "") +
                '</b><small title="' +
                esc(p.n) +
                '">' +
                esc(p.n) +
                "</small></span></label>"
              );
            })
            .join("") +
          "</div>" +
          (all.length > 12
            ? '<button class="link" data-act="trall" data-v="' +
              esc(b.id) +
              '">' +
              (TRS.all[b.id] ? "Mostrar menos" : "Mostrar todos os " + all.length + " produtos") +
              "</button>"
            : "") +
          "</details>"
        );
      })
      .join("");
    var nprod = chosen.reduce(function (t, b) {
        return t + trChosen(b).length;
      }, 0),
      pats = {};
    chosen.forEach(function (b) {
      trChosen(b).forEach(function (p) {
        trPatOf(p).forEach(function (x) {
          pats[x.nome] = 1;
        });
      });
    });
    var nsl =
      1 +
      1 +
      (TRS.inst ? 11 : 0) +
      (Object.keys(pats).length ? 1 : 0) +
      1 +
      chosen.reduce(function (t, b) {
        return t + (b.tpl.length || 1) + 1 + Math.ceil(trChosen(b).length / 4);
      }, 0) +
      (pats["Sistema Monobloco"] ? 1 : 0) +
      4;
    $("#app").innerHTML =
      '<section class="selv trv"><div><h1>Treinamento</h1><p class="sub">Escolha as linhas e famílias. O PowerPoint sai com a estética, os vídeos e os QR Codes 3D do treinamento oficial ILUMI, mais slides novos com os produtos, as patentes, os certificados e os argumentos para o público escolhido.</p>' +
      '<h2 class="trh">Linhas de interruptores e tomadas</h2><div class="trbs">' +
      TR_BLOCOS.filter(function (b) {
        return b.grupo === "linhas";
      })
        .map(tile)
        .join("") +
      "</div>" +
      '<h2 class="trh">Famílias</h2><div class="trbs">' +
      TR_BLOCOS.filter(function (b) {
        return b.grupo === "familias";
      })
        .map(tile)
        .join("") +
      "</div>" +
      (chosen.length
        ? '<h2 class="trh">Produtos em destaque</h2><p class="sub" style="margin-top:-8px">Cada produto marcado entra num slide de destaque (4 por slide). Já deixamos marcados os patenteados, os com foto e certificado.</p>' +
          lists
        : "") +
      "</div>" +
      '<aside class="panel"><div><h2>Seu treinamento</h2><p class="note" style="margin:6px 0 0">' +
      (chosen.length
        ? chosen.length +
          (chosen.length === 1 ? " linha/família" : " linhas/famílias") +
          " · " +
          nprod +
          " produtos em destaque · cerca de " +
          nsl +
          " slides"
        : "Escolha ao menos uma linha ou família.") +
      "</p>" +
      (Object.keys(pats).length
        ? '<p class="trpat">' +
          ic("cert") +
          "Patentes em destaque: <b>" +
          esc(Object.keys(pats).join(" e ")) +
          "</b></p>"
        : "") +
      "</div>" +
      '<label class="mrow"><input type="checkbox" data-trs="inst"' +
      (TRS.inst ? " checked" : "") +
      '> Apresentação institucional<small>11 slides</small></label><p class="note" style="margin:-14px 0 0 31px;font-size:12.5px">Sobre nós, feiras, prêmios, ISO 9001, qualidade e contato terra.</p>' +
      (SAMPLE
        ? '<label class="mrow"><input type="checkbox" data-trs="ia"' +
          (TRS.ia ? " checked" : "") +
          '> Dicas de venda escritas por IA</label><p class="note" style="margin:-14px 0 0 31px;font-size:12.5px">Uma dica por produto e o teste rápido, adaptados ao público. Usa o seu plano do Claude; revise antes de apresentar.</p>'
        : "") +
      '<div class="acts"><button class="btn btn-p" data-act="trgo"' +
      (chosen.length ? "" : " disabled") +
      ">" +
      ic("slides") +
      "Gerar treinamento</button></div></aside></section>" +
      footer();
  }
  function trAsk() {
    var w = document.createElement("div");
    w.className = "sw";
    w.style.zIndex = 90;
    w.innerHTML =
      '<div class="mod" role="dialog" aria-modal="true" aria-labelledby="trQ"><button class="xbtn" data-k="x" aria-label="Fechar">' +
      ic("x") +
      '</button><h2 id="trQ">Para quem é este treinamento?</h2><p class="lead2">Os argumentos, os dados dos produtos e o fechamento mudam conforme o público.</p><div class="trpub">' +
      Object.keys(TR_PUB)
        .map(function (k) {
          var p = TR_PUB[k];
          return (
            '<button data-k="' +
            k +
            '"><span class="e" aria-hidden="true">' +
            p.ic +
            "</span><b>" +
            esc(p.t) +
            "</b><small>" +
            esc(p.s) +
            "</small></button>"
          );
        })
        .join("") +
      "</div></div>";
    function close() {
      w.remove();
      if (!$("#layer").children.length) document.body.style.overflow = "";
    }
    w.addEventListener("click", function (e) {
      var b = e.target.closest("[data-k]");
      if (e.target === w) {
        close();
        return;
      }
      if (!b) return;
      close();
      if (b.dataset.k !== "x") genTreino2(b.dataset.k);
    });
    w.addEventListener("keydown", function (e) {
      if (e.key === "Escape") {
        e.stopPropagation();
        close();
      }
    });
    $("#layer").appendChild(w);
    document.body.style.overflow = "hidden";
    $(".trpub button", w).focus();
  }
  function loadJSZip() {
    if (window.JSZip) return Promise.resolve(window.JSZip);
    var urls = [
        "https://cdnjs.cloudflare.com/ajax/libs/jszip/3.10.1/jszip.min.js",
        "https://cdn.jsdelivr.net/npm/jszip@3.10.1/dist/jszip.min.js",
      ],
      i = 0;
    return new Promise(function (res, rej) {
      function next() {
        if (window.JSZip) return res(window.JSZip);
        if (i >= urls.length)
          return rej(
            new Error("Não foi possível carregar o montador do PowerPoint. Verifique a conexão e tente de novo."),
          );
        var s = document.createElement("script");
        s.src = urls[i++];
        s.onload = function () {
          window.JSZip ? res(window.JSZip) : next();
        };
        s.onerror = next;
        document.head.appendChild(s);
      }
      next();
    });
  }
  function trModel() {
    if (TR_MODEL) return Promise.resolve(TR_MODEL);
    return fetch("treino/modelo.json")
      .then(function (r) {
        if (!r.ok) throw new Error("O modelo do treinamento não foi encontrado nesta página.");
        return r.json();
      })
      .then(function (m) {
        TR_MODEL = m;
        return m;
      });
  }
  function trPhoto(p) {
    return productPhoto(p).then(function (r) {
      if (!r) return null;
      return {
        name: "p_" + String(p.c).replace(/[^\w-]/g, "") + ".jpeg",
        data: r.d.replace(/^data:image\/\w+;base64,/, ""),
        w: r.w,
        h: r.h,
      };
    });
  }
  function trAI(X) {
    var data = X.blocos.map(function (b) {
      return {
        bloco: b.nome,
        diferenciais: b.feat,
        produtos: b.items.map(function (t) {
          var o = {
            codigo: t.c,
            nome: t.n,
            descricao: t.desc,
            indicado_para: t.aplic,
            dados: trKeySpecs(t, 6)
              .map(function (k) {
                return k[0] + ": " + k[1];
              })
              .join("; "),
          };
          if (t.pats.length)
            o.tecnologia_patenteada = t.pats
              .map(function (x) {
                return x.nome + " - " + x.resumo;
              })
              .join(" ");
          if (t.cert) o.certificado_inmetro = t.cert;
          return o;
        }),
      };
    });
    var pub = trPub(X.pub);
    var prompt =
      "Você prepara um treinamento de vendas da ILUMI, fabricante brasileira de material elétrico. O público deste treinamento é: " +
      pub.t.toUpperCase() +
      " (" +
      pub.s +
      "). " +
      "Escreva em português do Brasil, frases curtas, no tom certo para esse público.\nREGRAS: use SOMENTE as informações abaixo. Não invente especificações, preços, prazos, garantias nem comparações com concorrentes. Destaque as tecnologias patenteadas e os certificados quando existirem.\n" +
      'Responda apenas com JSON: {"produtos":{"<codigo>":"uma dica de venda para ' +
      pub.t.toLowerCase() +
      ' sobre esse produto (máx. 110 caracteres)"},"quiz":[{"pergunta":"...","opcoes":["...","...","..."],"correta":0,"explicacao":"uma frase"}]}\n' +
      "Inclua todos os códigos e 4 perguntas no quiz, pensadas para " +
      pub.t.toLowerCase() +
      ' (3 opções cada, "correta" = índice 0 a 2, varie a posição).\n\nDADOS:\n' +
      JSON.stringify(data);
    return SAMPLE.json(prompt.slice(0, 200000), {
      onText: function (u) {
        busy(true, "A IA está escrevendo as dicas… (" + Math.round(u.text.length / 100) / 10 + " mil caracteres)");
      },
    }).then(function (r) {
      var out = { produtos: {}, quiz: [] };
      if (!r || typeof r !== "object") return null;
      var ok = {};
      X.blocos.forEach(function (b) {
        b.items.forEach(function (t) {
          ok[t.c] = 1;
        });
      });
      Object.keys(r.produtos || {}).forEach(function (c) {
        if (ok[c] && r.produtos[c]) out.produtos[c] = String(r.produtos[c]).slice(0, 160);
      });
      out.quiz = (Array.isArray(r.quiz) ? r.quiz : [])
        .filter(function (q) {
          return q && q.pergunta && Array.isArray(q.opcoes) && q.opcoes.length >= 3 && q.correta >= 0 && q.correta < 3;
        })
        .map(function (q) {
          return {
            pergunta: String(q.pergunta),
            opcoes: q.opcoes.slice(0, 3).map(String),
            correta: +q.correta,
            explicacao: String(q.explicacao || ""),
          };
        })
        .slice(0, 4);
      return out;
    });
  }
  function genTreino2(pub) {
    var chosen = TR_BLOCOS.filter(function (b) {
      return TRS.b.indexOf(b.id) >= 0;
    });
    if (!chosen.length) return;
    var X = {
        pub: pub,
        inst: TRS.inst,
        photos: {},
        ai: null,
        blocos: chosen.map(function (b) {
          var all = trBlocoProds(b),
            items = trChosen(b).map(function (p) {
              var t = trPrep(p);
              t.pats = trPatOf(p);
              return t;
            });
          return Object.assign({}, b, { all: all, items: items });
        }),
        aprender: {
          balconista: [
            "O que cada linha tem de diferente",
            "As tecnologias patenteadas ILUMI",
            "Como indicar o produto certo",
            "O que perguntar ao cliente",
          ],
          lojista: [
            "Por que ter cada linha na loja",
            "Tecnologias patenteadas: o que só a ILUMI tem",
            "Como expor e o que não pode faltar",
            "Dados para pedido",
          ],
          vendedor: [
            "Como abrir a visita ao lojista",
            "Tecnologias patenteadas e diferenciais",
            "Respostas para as objeções mais comuns",
            "Dados para fechar o pedido",
          ],
          eletricista: [
            "Instalação de cada linha",
            "Sistema Monobloco e Soquete Pop",
            "Segurança e certificação",
            "Dados técnicos dos produtos",
          ],
        }[pub],
      },
      aiNote = "";
    var items = [];
    X.blocos.forEach(function (b) {
      items = items.concat(b.items);
    });
    busy(true, "Carregando o modelo do treinamento…");
    Promise.all([loadJSZip(), trModel()])
      .then(function (r) {
        var Z = r[0],
          M = r[1];
        return mapLimit(
          items,
          4,
          function (t) {
            return trPhoto(t.raw);
          },
          function (d, n) {
            busy(true, "Buscando fotos dos produtos " + d + "/" + n + "…");
          },
        )
          .then(function (phs) {
            phs.forEach(function (p, i) {
              if (p) X.photos[items[i].c] = p;
            });
            if (!TRS.ia || !SAMPLE) return null;
            busy(true, "A IA está escrevendo as dicas… (pode levar 1 a 2 minutos)");
            return trAI(X).catch(function (e) {
              var c = e && e.code;
              if (/not_granted|sampling_disabled|not_declared|capability_disabled|capability_removed/.test(c || "")) {
                SAMPLE = null;
                aiNote = " Sem as dicas de IA: o uso do Claude não foi liberado nesta página.";
              } else aiNote = " Sem as dicas de IA desta vez.";
              return null;
            });
          })
          .then(function (ai) {
            X.ai = ai;
            busy(true, "Montando os slides…");
            var plan = trPlan(M, X);
            return treBuild(
              Z,
              M,
              plan,
              function (f) {
                return fetch("treino/m/" + f).then(function (r) {
                  if (!r.ok) throw new Error("Arquivo do modelo ausente: " + f);
                  return r.arrayBuffer();
                });
              },
              function (d, n) {
                busy(true, "Baixando vídeos e imagens do modelo " + d + "/" + n + "…");
              },
            ).then(function (blob) {
              busy(false);
              items.forEach(function (t) {
                track(t.c, "exports");
              });
              var nf = items.length - Object.keys(X.photos).length,
                name = "treinamento-ilumi-" + pub + "-" + new Date().toISOString().slice(0, 10) + ".pptx";
              return saveFile(name, blob).then(function (ok) {
                if (ok)
                  toast(
                    "Treinamento para " +
                      trPub(pub).t.toLowerCase() +
                      " baixado: " +
                      plan.length +
                      " slides" +
                      (nf ? ", " + nf + " produto(s) sem foto" : "") +
                      "." +
                      aiNote,
                    6000,
                  );
              });
            });
          });
      })
      .catch(function (e) {
        busy(false);
        toast((e && e.message) || "Não foi possível gerar o treinamento.", 6000);
      });
  }

  /* ===================== Materiais: Treinamentos (PowerPoint) e Catálogo de Produtos PDF =====================
   Tudo que é alteração fica no Painel administrativo (abas "Treinamentos" e "Catálogo PDF").
   No site próprio: o painel baixa o index.html e o arquivo novo para enviar ao servidor.
   No claude.ai: o arquivo é publicado junto com a página (PowerPoint é guardado em partes, porque
   o claude.ai não serve .pptx; o download remonta o arquivo). */
  var TR_GERADOR = false; /* gerador por público guardado para uma próxima etapa */
  var TR_PADRAO = {
    id: "treino-2026",
    t: "Treinamento de Produtos 2026",
    tipo: "modelo",
    cover: "treino/m/image1.jpeg",
    slides: 64,
    videos: 7,
    size: 35000000,
    thumbs: 1,
    d: "A apresentação completa da UniILUMI: institucional, feiras e prêmios, ISO 9001, contato terra, todas as linhas de interruptores e tomadas, sistema Monobloco, caixas e quadros, pinos, canaletas, iluminação, Linha Flex e sensores.",
  };
  var MAT = {
    treinos: {
      key: "treinos",
      nome: "Treinamentos",
      um: "treinamento",
      ext: "pptx",
      dir: "treino",
      hash: "#/admin?tab=treinos",
      mime: "application/vnd.openxmlformats-officedocument.presentationml.presentation",
      accept: ".pptx,application/vnd.openxmlformats-officedocument.presentationml.presentation",
    },
    marketing: {
      key: "marketing",
      nome: "Catálogo PDF",
      um: "PDF",
      ext: "pdf",
      dir: "marketing",
      hash: "#/admin?tab=marketing",
      mime: "application/pdf",
      accept: "application/pdf,.pdf",
    },
  };
  var CLAUDE_MAX = 15 * 1048576;
  function matList(k) {
    if (k === "treinos") return Array.isArray(D.treinos) ? D.treinos : [TR_PADRAO];
    return Array.isArray(D.marketing) ? D.marketing : [];
  }
  function matGet(k, id) {
    return matList(k).filter(function (x) {
      return x.id === id;
    })[0];
  }
  function fmtMB(b) {
    return b >= 1048576
      ? (b / 1048576).toLocaleString("pt-BR", { maximumFractionDigits: 1 }) + " MB"
      : Math.max(1, Math.round(b / 1024)) + " KB";
  }
  function fileName(t, ext) {
    return (
      (String(t || "")
        .replace(/[\\/:*?"<>|]+/g, "")
        .trim() || "arquivo") +
      "." +
      ext
    );
  }
  function slugId(t) {
    return (
      (nrm(t)
        .replace(/[^a-z0-9]+/g, "-")
        .replace(/^-|-$/g, "")
        .slice(0, 50) || "material") +
      "-" +
      Date.now().toString(36)
    );
  }

  /* ---------- páginas públicas (só leitura) ---------- */
  function renderTreinoView() {
    if (TR_GERADOR) renderTreino();
    else renderTreinos();
  }
  function renderTreinos() {
    var L = matList("treinos");
    if (!L.length) {
      $("#app").innerHTML =
        '<div class="empty" style="padding-top:80px"><h2>Nenhum treinamento publicado</h2><p>Os treinamentos aparecem aqui assim que forem publicados pelo painel administrativo.</p></div>' +
        footer();
      return;
    }
    var m = L[0],
      rest = L.slice(1),
      th = "";
    if (m.thumbs) {
      for (var i = 1; i <= (m.slides || 0); i++) {
        var n = ("0" + i).slice(-2);
        th +=
          '<button class="trth" data-act="trzoom" data-v="' +
          n +
          '" aria-label="Ampliar slide ' +
          i +
          '"><img src="treino/thumbs/s-' +
          n +
          '.jpg" alt="" loading="lazy" decoding="async"><span>' +
          i +
          "</span></button>";
      }
    }
    var facts = [];
    if (m.slides) facts.push("<li><b>" + m.slides + "</b><span>slides</span></li>");
    if (m.videos) facts.push("<li><b>" + m.videos + "</b><span>vídeos</span></li>");
    if (m.size)
      facts.push(
        "<li><b>" +
          fmtMB(m.size).replace(/ .*/, "") +
          "</b><span>" +
          fmtMB(m.size).replace(/^\S+ /, "") +
          "</span></li>",
      );
    $("#app").innerHTML =
      '<section class="trbase"><div class="trcov">' +
      (m.cover
        ? '<img src="' + esc(m.cover) + '" alt="Capa: ' + esc(m.t) + '">'
        : '<span class="mkpdf" style="color:#fff">' + ic("slides") + "<b>PPTX</b></span>") +
      '</div><div class="trinfo"><p class="eyebrow">Treinamento</p><h1>' +
      esc(m.t) +
      "</h1>" +
      (m.d ? '<p class="sub">' + esc(m.d) + "</p>" : "") +
      (facts.length ? '<ul class="trfacts">' + facts.join("") + "</ul>" : "") +
      '<button class="btn btn-p" data-act="trdl" data-v="' +
      esc(m.id) +
      '">' +
      ic("dl") +
      "Baixar PowerPoint</button>" +
      (m.tipo === "modelo"
        ? '<p class="note" style="margin-top:10px">Arquivo .pptx com as fontes embutidas. Os vídeos vão em 720p para o arquivo ficar mais leve.</p>'
        : "") +
      "</div></section>" +
      (rest.length
        ? '<section class="sec" style="margin-top:44px"><div class="sec-h"><div><h2>Também disponível</h2></div></div><div class="mkg wide">' +
          rest
            .map(function (x) {
              return matCard("treinos", x);
            })
            .join("") +
          "</div></section>"
        : "") +
      (th
        ? '<section class="sec" style="margin-top:44px"><div class="sec-h"><div><h2>Slides do treinamento</h2></div></div><div class="trths">' +
          th +
          "</div></section>"
        : "") +
      footer();
  }
  function matCard(k, m) {
    var tr = k === "treinos";
    return (
      '<article class="mkc' +
      (tr ? " tr" : "") +
      '">' +
      (tr
        ? '<div class="mkcov">'
        : '<a class="mkcov" href="' +
          esc(matOpenUrl(m)) +
          '" target="_blank" rel="noopener" aria-label="Abrir ' +
          esc(m.t) +
          '">') +
      (m.cover
        ? '<img src="' + esc(m.cover) + '" alt="" loading="lazy">'
        : '<span class="mkpdf">' + ic(tr ? "slides" : "doc") + "<b>" + (tr ? "PPTX" : "PDF") + "</b></span>") +
      (tr ? "</div>" : "</a>") +
      '<div class="mkb"><h3>' +
      esc(m.t) +
      "</h3>" +
      (m.d ? "<p>" + esc(m.d) + "</p>" : "") +
      "<small>" +
      (tr ? "PowerPoint" + (m.slides ? " · " + m.slides + " slides" : "") : "PDF") +
      (m.size ? " · " + fmtMB(m.size) : "") +
      (m.dt ? " · " + new Date(m.dt).toLocaleDateString("pt-BR") : "") +
      "</small>" +
      '<div class="mka">' +
      (tr
        ? ""
        : '<a class="btn btn-p btn-sm" href="' +
          esc(matOpenUrl(m)) +
          '" target="_blank" rel="noopener">' +
          ic("doc") +
          "Abrir</a>") +
      '<button class="btn ' +
      (tr ? "btn-p" : "btn-g") +
      ' btn-sm" data-act="' +
      (tr ? "trdl" : "mkdl") +
      '" data-v="' +
      esc(m.id) +
      '">' +
      ic("dl") +
      "Baixar</button></div></div></article>"
    );
  }
  function renderMarketing() {
    var L = matList("marketing");
    $("#app").innerHTML =
      '<section class="mkv"><div class="adm-h" style="padding-top:28px"><div><h1>Catálogo de Produtos PDF</h1><p class="sub" style="margin-bottom:0">Catálogos e materiais de marketing em PDF para abrir, baixar e enviar aos clientes.</p></div></div>' +
      (L.length
        ? '<div class="mkg">' +
          L.map(function (m) {
            return matCard("marketing", m);
          }).join("") +
          "</div>"
        : '<div class="empty"><h2>Nenhum PDF publicado ainda</h2><p>Os catálogos em PDF aparecem aqui assim que forem publicados pelo painel administrativo.</p></div>') +
      "</section>" +
      footer();
  }

  /* ---------- downloads ---------- */
  function mktDownload(id, btn) {
    var m = matGet("marketing", id);
    if (!m) return;
    if (isLinkF(m)) {
      window.open(matDlUrl(m), "_blank", "noopener");
      return;
    }
    if (btn) btn.disabled = true;
    fetch(m.f)
      .then(function (r) {
        if (!r.ok) throw 0;
        return r.blob();
      })
      .then(function (b) {
        return saveFile(fileName(m.t, "pdf"), b);
      })
      .catch(function () {
        toast("Não foi possível baixar o PDF. Use “Abrir”.");
      })
      .then(function () {
        if (btn) btn.disabled = false;
      });
  }
  function trDownload(id, btn) {
    var m = matGet("treinos", id);
    if (!m) return;
    if (isLinkF(m)) {
      window.open(matDlUrl(m), "_blank", "noopener");
      return;
    }
    if (btn) btn.disabled = true;
    var name = fileName(m.t, "pptx");
    var p;
    if (m.tipo === "modelo") {
      busy(true, "Carregando o treinamento…");
      p = Promise.all([loadJSZip(), trModel()]).then(function (r) {
        var plan = [];
        for (var i = 1; i <= (m.slides || 64); i++) plan.push({ tpl: i });
        return treBuild(
          r[0],
          r[1],
          plan,
          function (f) {
            return fetch("treino/m/" + f).then(function (x) {
              if (!x.ok) throw new Error("Arquivo do treinamento ausente: " + f);
              return x.arrayBuffer();
            });
          },
          function (d, n) {
            busy(true, "Baixando vídeos e imagens " + d + "/" + n + "…");
          },
        );
      });
    } else if (m.tipo === "pacote") {
      busy(true, "Carregando o treinamento…");
      p = pacoteMontar(m);
    } else {
      busy(true, "Baixando o treinamento…");
      p = fetch(m.f).then(function (r) {
        if (!r.ok) throw new Error("O arquivo " + m.f + " não foi encontrado no site.");
        return r.blob();
      });
    }
    p.then(function (blob) {
      busy(false);
      if (!(blob instanceof Blob)) blob = new Blob([blob], { type: MAT.treinos.mime });
      return saveFile(name, blob).then(function (ok) {
        if (ok) toast("Treinamento baixado.");
      });
    })
      .catch(function (e) {
        busy(false);
        toast((e && e.message) || "Não foi possível baixar o treinamento.", 6000);
      })
      .then(function () {
        if (btn) btn.disabled = false;
      });
  }
  /* PowerPoint guardado em partes (claude.ai): pacote.json com os XML + mídias como arquivos */
  var PAC_SERV = /\.(png|jpe?g|gif|svg|webp|mp4|webm|mp3|wav|ogg)$/i;
  function pacoteDividir(file, dir) {
    return loadJSZip()
      .then(function (Z) {
        return Z.loadAsync(file);
      })
      .then(function (z) {
        var pac = { v: 1, e: {}, m: [] },
          files = {},
          names = Object.keys(z.files).filter(function (n) {
            return !z.files[n].dir;
          }),
          thumb = null,
          slides = 0;
        return Promise.all(
          names.map(function (n) {
            var e = z.files[n];
            if (/^ppt\/slides\/slide\d+\.xml$/.test(n)) slides++;
            if (PAC_SERV.test(n))
              return e.async("blob").then(function (b) {
                if (b.size > CLAUDE_MAX)
                  throw new Error(
                    "O vídeo/imagem " +
                      n.split("/").pop() +
                      " tem " +
                      fmtMB(b.size) +
                      " (limite de 15 MB por arquivo no claude.ai). Use o painel no seu site para esse treinamento.",
                  );
                var ext = n.split(".").pop().toLowerCase(),
                  ty = {
                    png: "image/png",
                    jpg: "image/jpeg",
                    jpeg: "image/jpeg",
                    gif: "image/gif",
                    svg: "image/svg+xml",
                    webp: "image/webp",
                    mp4: "video/mp4",
                    webm: "video/webm",
                    mp3: "audio/mpeg",
                    wav: "audio/wav",
                    ogg: "audio/ogg",
                  }[ext];
                files[dir + "/" + n] = new Blob([b], { type: ty });
                pac.m.push(n);
                if (n === "docProps/thumbnail.jpeg") thumb = b;
              });
            if (/\.(xml|rels)$/i.test(n))
              return e.async("string").then(function (t) {
                pac.e[n] = { t: t };
              });
            return e.async("base64").then(function (t) {
              pac.e[n] = { b: t };
            });
          }),
        ).then(function () {
          var js = JSON.stringify(pac);
          if (js.length > CLAUDE_MAX)
            throw new Error(
              "O PowerPoint tem conteúdo demais para o claude.ai. Use o painel no seu site para esse treinamento.",
            );
          files[dir + "/pacote.json"] = js;
          return { files: files, thumb: thumb, slides: slides };
        });
      });
  }
  function pacoteMontar(m) {
    var dir = m.f.replace(/\/pacote\.json$/, "");
    return Promise.all([
      loadJSZip(),
      fetch(m.f).then(function (r) {
        if (!r.ok) throw new Error("Treinamento não encontrado.");
        return r.json();
      }),
    ]).then(function (r) {
      var z = new r[0](),
        pac = r[1];
      Object.keys(pac.e).forEach(function (n) {
        var v = pac.e[n];
        if (v.b != null) z.file(n, v.b, { base64: true });
        else z.file(n, v.t);
      });
      var done = 0;
      return treMapLimit(pac.m, 6, function (n) {
        return fetch(dir + "/" + n)
          .then(function (x) {
            if (!x.ok) throw new Error("Parte do treinamento ausente: " + n);
            return x.arrayBuffer();
          })
          .then(function (b) {
            z.file(n, b);
            done++;
            busy(true, "Baixando o treinamento " + done + "/" + pac.m.length + "…");
          });
      }).then(function () {
        return z.generateAsync({
          type: "blob",
          mimeType: MAT.treinos.mime,
          compression: "DEFLATE",
          compressionOptions: { level: 3 },
        });
      });
    });
  }

  /* ---------- painel: abas Treinamentos e Catálogo PDF ---------- */
  function drawMatAdmin(b, k) {
    var C = MAT[k],
      L = matList(k);
    b.innerHTML =
      '<div class="adm-h" style="padding-top:0;margin-bottom:16px"><div><h2 style="font-size:22px">' +
      (k === "treinos" ? "Treinamentos em PowerPoint" : "Catálogo de Produtos PDF") +
      '</h2><p class="note" style="margin:6px 0 0">' +
      (k === "treinos"
        ? "O primeiro da lista é o destaque da aba Treinamento."
        : "Aparecem na aba “Catálogo de Produtos PDF”, nesta ordem.") +
      (ART
        ? " No claude.ai, cada arquivo pode ter até 15 MB."
        : " No seu site, o painel baixa o index.html e o arquivo para você enviar ao servidor.") +
      "</p></div>" +
      '<button class="btn btn-p" data-act="matnew" data-v="' +
      k +
      '">' +
      ic("upload") +
      "Adicionar " +
      C.um +
      "</button></div>" +
      (L.length
        ? '<div class="rows">' +
          L.map(function (m, i) {
            return (
              '<div class="row matrow"><span class="th mth">' +
              (m.cover ? '<img src="' + esc(m.cover) + '" alt="">' : ic(k === "treinos" ? "slides" : "doc")) +
              "</span>" +
              '<div class="info"><div class="code" style="font-size:16px">' +
              esc(m.t) +
              (i === 0 && k === "treinos" ? ' <span class="tag ok">Destaque</span>' : "") +
              '</div><p class="nm" style="min-height:0">' +
              esc(
                [
                  m.tipo === "modelo"
                    ? "Treinamento oficial (modelo do Canva)"
                    : k === "treinos"
                      ? "PowerPoint"
                      : "PDF",
                  m.slides ? m.slides + " slides" : "",
                  m.size ? fmtMB(m.size) : "",
                  m.dt ? new Date(m.dt).toLocaleDateString("pt-BR") : "",
                ]
                  .filter(Boolean)
                  .join(" · "),
              ) +
              "</p></div>" +
              '<div class="matb">' +
              (i > 0
                ? '<button class="ibtn" data-act="matup" data-v="' +
                  k +
                  "|" +
                  esc(m.id) +
                  '" aria-label="Subir na lista" title="Subir na lista">' +
                  ic("cl").replace('class="i"', 'class="i" style="transform:rotate(90deg)"') +
                  "</button>"
                : "") +
              '<button class="ibtn" data-act="matedit" data-v="' +
              k +
              "|" +
              esc(m.id) +
              '" aria-label="Editar" title="Editar título, descrição e capa">' +
              ic("edit") +
              '</button><button class="ibtn" data-act="matdel" data-v="' +
              k +
              "|" +
              esc(m.id) +
              '" aria-label="Remover" title="Remover">' +
              ic("trash") +
              "</button></div></div>"
            );
          }).join("") +
          "</div>"
        : '<div class="empty"><h2>Nada publicado</h2><p>Use “Adicionar ' + C.um + "”.</p></div>");
  }
  function drvId(u) {
    var m = /\/d\/([\w-]{20,})|[?&]id=([\w-]{20,})/.exec(String(u || ""));
    return m ? m[1] || m[2] : "";
  }
  function isLinkF(m) {
    return /^https?:\/\//i.test((m && m.f) || "");
  }
  function matOpenUrl(m) {
    var id = isLinkF(m) && drvId(m.f);
    return id ? "https://drive.google.com/file/d/" + id + "/view" : m.f;
  }
  function matDlUrl(m) {
    var id = isLinkF(m) && drvId(m.f);
    return id ? "https://drive.google.com/uc?export=download&id=" + id : m.f;
  }
  function mpOn() {
    return !(D && D.mktOff);
  }
  function matSet(k, L) {
    if (k === "treinos") D.treinos = L;
    else D.marketing = L;
  }
  function matForm(k, id) {
    if (!ADMIN) return;
    var C = MAT[k],
      m = id ? matGet(k, id) : null,
      cover = (m && m.cover) || "",
      w = document.createElement("div");
    w.className = "sw";
    w.style.zIndex = 90;
    w.innerHTML =
      '<div class="mod" role="dialog" aria-modal="true" aria-labelledby="mfT"><button class="xbtn" data-k="x" aria-label="Fechar">' +
      ic("x") +
      '</button><h2 id="mfT">' +
      (m ? "Editar " : "Adicionar ") +
      C.um +
      '</h2><p class="lead2">' +
      (m
        ? "Altere o título, a descrição ou a capa."
        : k === "treinos"
          ? "Envie o arquivo .pptx do treinamento."
          : "Envie o arquivo PDF.") +
      "</p>" +
      '<div class="fgrid"><div class="field full"><label for="mft">Título *</label><input id="mft" maxlength="90" value="' +
      esc(m ? m.t : "") +
      '"><small class="msg" hidden></small></div>' +
      '<div class="field full"><label for="mfd">Descrição</label><textarea id="mfd" maxlength="400" style="min-height:80px">' +
      esc((m && m.d) || "") +
      "</textarea></div>" +
      '<div class="field full"><label for="mfl">Link do Google Drive' +
      (m ? "" : " (ou envie o arquivo abaixo)") +
      '</label><input id="mfl" type="url" placeholder="https://drive.google.com/file/d/…" value="' +
      esc(m && isLinkF(m) ? m.f : "") +
      '"><small>Recomendado para arquivos grandes. No Drive, deixe o compartilhamento em “Qualquer pessoa com o link”.</small><small class="msg" hidden></small></div>' +
      (m
        ? ""
        : '<div class="field full"><label for="mff">Arquivo ' +
          (k === "treinos" ? "PowerPoint (.pptx)" : "PDF") +
          " *" +
          (ART ? " (até 15 MB" + (k === "treinos" ? " por vídeo/imagem" : "") + " no claude.ai)" : "") +
          '</label><input id="mff" type="file" accept="' +
          C.accept +
          '"><small class="msg" hidden></small></div>') +
      '<div class="field full"><label for="mfc">Capa (imagem, opcional)</label><div style="display:flex;gap:12px;align-items:center"><span class="imgprev" id="mfcp">' +
      (cover ? '<img src="' + esc(cover) + '" alt="">' : ic("image")) +
      '</span><input id="mfc" type="file" accept="image/*"></div>' +
      (k === "treinos" && !m ? "<small>Sem capa, usamos a miniatura do próprio PowerPoint.</small>" : "") +
      "</div></div>" +
      '<div class="mfoot"><button class="btn btn-g" data-k="x">Cancelar</button><button class="btn btn-p" data-k="ok">' +
      ic(m ? "check" : "upload") +
      (m ? "Salvar" : "Publicar") +
      "</button></div></div>";
    function close() {
      w.remove();
      if (!$("#layer").children.length) document.body.style.overflow = "";
    }
    function err(fid, t) {
      var f = $("#" + fid, w).closest(".field"),
        g = $(".msg", f);
      g.hidden = !t;
      g.textContent = t || "";
      f.classList.toggle("err", !!t);
    }
    $("#mfc", w).addEventListener("change", function () {
      var f = this.files[0];
      if (!f) return;
      shrinkImg(f, 120000, [960, 720, 560])
        .then(function (d) {
          cover = d;
          $("#mfcp", w).innerHTML = '<img src="' + d + '" alt="">';
        })
        .catch(function () {
          toast("Não consegui abrir essa imagem. Tente JPG ou PNG.");
        });
    });
    w.addEventListener("click", function (e) {
      var b = e.target.closest("[data-k]");
      if (e.target === w) {
        close();
        return;
      }
      if (!b) return;
      if (b.dataset.k === "x") {
        close();
        return;
      }
      var t = $("#mft", w).value.trim(),
        d = $("#mfd", w).value.trim();
      err("mft", "");
      if (!t) {
        err("mft", "Informe o título.");
        return;
      }
      var lk = $("#mfl", w).value.trim();
      err("mfl", "");
      if (lk && !drvId(lk) && !/^https:\/\//i.test(lk)) {
        err("mfl", "Cole o link completo, começando com https://");
        return;
      }
      if (m) {
        var L = matList(k).map(function (x) {
            if (x.id !== m.id) return x;
            var y = Object.assign({}, x, { t: t, d: d, cover: cover || x.cover });
            if (lk) {
              y.f = lk;
              y.tipo = k === "treinos" ? "arquivo" : y.tipo;
              delete y.parts;
            }
            return y;
          }),
          old = matList(k);
        matSet(k, L);
        close();
        publish("“" + t + "” atualizado.", C.hash).then(function (ok) {
          if (!ok) matSet(k, old);
        });
        return;
      }
      var f = $("#mff", w).files[0];
      err("mff", "");
      if (!f && lk) {
        var it = { id: slugId(t), t: t, d: d, dt: new Date().toISOString(), f: lk };
        if (k === "treinos") it.tipo = "arquivo";
        if (cover) it.cover = cover;
        close();
        var o2 = matList(k);
        matSet(k, k === "treinos" ? [it].concat(o2) : o2.concat([it]));
        publish("“" + t + "” publicado.", C.hash).then(function (ok) {
          if (!ok) matSet(k, o2);
        });
        return;
      }
      if (!f) {
        err("mff", "Escolha o arquivo ou cole o link do Drive.");
        return;
      }
      if (!new RegExp("\\." + C.ext + "$", "i").test(f.name)) {
        err("mff", "O arquivo precisa ser ." + C.ext + ".");
        return;
      }
      if (k === "marketing" && ART && f.size > CLAUDE_MAX) {
        err(
          "mff",
          "O PDF tem " +
            fmtMB(f.size) +
            ". No claude.ai o limite é 15 MB: compacte o PDF ou publique pelo painel no seu site.",
        );
        return;
      }
      var nid = slugId(t),
        item = { id: nid, t: t, d: d, size: f.size, dt: new Date().toISOString() };
      if (cover) item.cover = cover;
      close();
      var prep;
      if (k === "marketing") {
        item.f = "marketing/" + nid + ".pdf";
        var fl = {};
        fl[item.f] = new Blob([f], { type: "application/pdf" });
        prep = Promise.resolve(fl);
      } else {
        busy(true, "Lendo o PowerPoint…");
        prep = loadJSZip()
          .then(function (Z) {
            return Z.loadAsync(f);
          })
          .then(function (z) {
            item.slides = Object.keys(z.files).filter(function (n) {
              return /^ppt\/slides\/slide\d+\.xml$/.test(n);
            }).length;
            var th = z.file("docProps/thumbnail.jpeg");
            return (
              th && !item.cover
                ? th.async("base64").then(function (b) {
                    item.cover = "data:image/jpeg;base64," + b;
                  })
                : Promise.resolve()
            ).then(function () {
              if (!ART) {
                item.tipo = "arquivo";
                item.f = "treino/" + nid + ".pptx";
                var fl = {};
                fl[item.f] = new Blob([f], { type: MAT.treinos.mime });
                return fl;
              }
              item.tipo = "pacote";
              item.f = "treino/" + nid + "/pacote.json";
              busy(true, "Preparando o PowerPoint para o claude.ai…");
              return pacoteDividir(f, "treino/" + nid).then(function (r) {
                item.parts = Object.keys(r.files);
                var tot = 0;
                Object.keys(r.files).forEach(function (p) {
                  var v = r.files[p];
                  tot += typeof v === "string" ? v.length : v.size;
                });
                if (item.parts.length > 240 || tot > 60 * 1048576)
                  throw new Error(
                    "Esse PowerPoint é grande demais para publicar pelo claude.ai (" +
                      fmtMB(tot) +
                      "). Use o painel no seu site para ele.",
                  );
                return r.files;
              });
            });
          })
          .then(function (fl) {
            busy(false);
            return fl;
          });
      }
      prep
        .then(function (files) {
          var old = matList(k);
          matSet(k, k === "treinos" ? [item].concat(old) : old.concat([item]));
          return publish("“" + t + "” publicado.", C.hash, files).then(function (ok) {
            if (!ok) matSet(k, old);
          });
        })
        .catch(function (e2) {
          busy(false);
          toast((e2 && e2.message) || "Não foi possível ler o arquivo.", 8000);
        });
    });
    w.addEventListener("keydown", function (e) {
      if (e.key === "Escape") {
        e.stopPropagation();
        close();
      }
    });
    $("#layer").appendChild(w);
    document.body.style.overflow = "hidden";
    $("#mft", w).focus();
  }
  function matDel(k, id) {
    var m = matGet(k, id);
    if (!m || !ADMIN) return;
    ask({
      title: "Remover “" + m.t + "”?",
      text: (k === "treinos" ? "O treinamento" : "O PDF") + " deixa de aparecer para todos que acessam o catálogo.",
      ok: "Remover",
      danger: true,
    }).then(function (ok) {
      if (!ok) return;
      var old = matList(k),
        files = {};
      matSet(
        k,
        old.filter(function (x) {
          return x.id !== id;
        }),
      );
      if (m.tipo !== "modelo") {
        if (m.parts)
          m.parts.forEach(function (p) {
            files[p] = null;
          });
        else if (m.f && !isLinkF(m)) files[m.f] = null;
        if (m.cover && !/^data:/.test(m.cover)) files[m.cover] = null;
      }
      publish("“" + m.t + "” removido.", MAT[k].hash, Object.keys(files).length ? files : null).then(function (r) {
        if (!r) matSet(k, old);
      });
    });
  }
  function matUp(k, id) {
    var L = matList(k).slice(),
      i = L.findIndex(function (x) {
        return x.id === id;
      });
    if (i < 1) return;
    var x = L.splice(i, 1)[0];
    L.splice(i - 1, 0, x);
    var old = matList(k);
    matSet(k, L);
    publish("Ordem atualizada.", MAT[k].hash).then(function (ok) {
      if (!ok) matSet(k, old);
    });
  }

  /* ===================== painel: pendências do cadastro ===================== */
  var PEND_TIPOS = [
    ["foto", "Sem foto"],
    ["cert", "Sem certificado cadastrado"],
    ["naoenc", "Certificado não encontrado"],
    ["venc", "Certificado vencido"],
    ["texto", "Sem descrição ou aplicação"],
  ];
  var PEND_OBRIG = /^(Interruptores e Tomadas|Plugues e Adaptadores|Extensões e Filtros)$/;
  var PS = { t: "", q: "", fam: "" };
  function pendOf(p) {
    var o = [];
    if (!p.i) o.push("foto");
    if (!p.cs || p.cs === "texto") o.push("cert");
    else if (p.cs === "nao-encontrado") o.push("naoenc");
    if (p.cm && certExpired(p.cm)) o.push("venc");
    if (!p.desc || !p.aplic) o.push("texto");
    return o;
  }
  function pendRows() {
    return P.map(function (p) {
      return { p: p, t: pendOf(p) };
    }).filter(function (r) {
      return r.t.length;
    });
  }
  function pendCount() {
    return pendRows().length;
  }
  function pendDesc(r, k) {
    var p = r.p;
    if (k === "venc") return "Vencido em " + (p.cm.val || "-") + (p.cm.num ? " · " + p.cm.num : "");
    if (k === "cert")
      return PEND_OBRIG.test(p.familia || "") ? "Família com certificação obrigatória" : "Sem link e sem observação";
    if (k === "naoenc") return p.ct || "Não encontrado";
    if (k === "foto") return "Sem link de imagem";
    return !p.desc ? "Sem descrição" : "Sem aplicação";
  }
  function drawPend(b) {
    var all = pendRows(),
      cnt = {};
    PEND_TIPOS.forEach(function (t) {
      cnt[t[0]] = 0;
    });
    all.forEach(function (r) {
      r.t.forEach(function (k) {
        cnt[k]++;
      });
    });
    var fams = {};
    all.forEach(function (r) {
      if (r.p.familia) fams[r.p.familia] = 1;
    });
    b.innerHTML =
      '<p class="sub" style="margin-top:0">Produtos com alguma informação faltando. Corrija um a um em “Editar” ou baixe a lista, ajuste a planilha e importe em “Bases de dados”.</p>' +
      '<div class="pcards">' +
      PEND_TIPOS.map(function (t) {
        return (
          '<button class="pcard' +
          (PS.t === t[0] ? " on" : "") +
          '" data-act="pendt" data-v="' +
          t[0] +
          '"><b class="num">' +
          cnt[t[0]] +
          "</b><span>" +
          t[1] +
          "</span></button>"
        );
      }).join("") +
      "</div>" +
      '<div class="frow" style="margin:18px 0 14px"><div class="field" style="flex:1;max-width:360px"><label for="pq">Buscar</label><input id="pq" type="search" placeholder="Código ou nome" value="' +
      esc(PS.q) +
      '"></div>' +
      '<div class="field" style="min-width:220px"><label for="pf">Família</label><select id="pf"><option value="">Todas</option>' +
      Object.keys(fams)
        .sort(ncmp)
        .map(function (f) {
          return "<option" + (PS.fam === f ? " selected" : "") + ">" + esc(f) + "</option>";
        })
        .join("") +
      "</select></div>" +
      '<div style="margin-left:auto;align-self:end;display:flex;gap:8px">' +
      (PS.t ? '<button class="btn btn-g btn-sm" data-act="pendt" data-v="">Ver todas</button>' : "") +
      '<button class="btn btn-p btn-sm" data-act="pendxls">' +
      ic("sheet") +
      "Baixar Excel</button></div></div>" +
      '<div class="tblw"><table class="ptable"><thead><tr><th>Código</th><th>Produto</th><th class="hide-s">Família</th><th>Pendência</th><th></th></tr></thead><tbody id="pRows"></tbody></table></div><p class="note" id="pMore" style="margin-top:10px"></p>';
    var draw = function () {
      var tk = tokens(PS.q),
        L = pendFilter(all, tk);
      $("#pRows").innerHTML =
        L.slice(0, 200)
          .map(function (r) {
            var ks = PS.t ? [PS.t] : r.t;
            return (
              '<tr><td class="c">' +
              esc(r.p.c) +
              "</td><td>" +
              esc(r.p.n) +
              '</td><td class="hide-s">' +
              esc(r.p.familia || "-") +
              "</td><td>" +
              ks
                .map(function (k) {
                  return (
                    '<span class="tag ' +
                    (k === "venc" || k === "naoenc"
                      ? "warn"
                      : k === "cert" && PEND_OBRIG.test(r.p.familia || "")
                        ? "warn"
                        : "") +
                    '" title="' +
                    esc(pendDesc(r, k)) +
                    '">' +
                    esc(
                      k === "venc"
                        ? "Vencido em " + (r.p.cm.val || "-")
                        : PEND_TIPOS.filter(function (t) {
                            return t[0] === k;
                          })[0][1],
                    ) +
                    "</span>"
                  );
                })
                .join(" ") +
              '</td><td class="a"><button class="ibtn" data-act="edit" data-c="' +
              esc(r.p.c) +
              '" aria-label="Editar ' +
              esc(r.p.c) +
              '">' +
              ic("edit") +
              "</button></td></tr>"
            );
          })
          .join("") || '<tr><td colspan="5" class="note">Nenhuma pendência com esses filtros.</td></tr>';
      $("#pMore").textContent =
        L.length > 200
          ? "Mostrando 200 de " + L.length + ". Use a busca ou baixe o Excel para ver todas."
          : L.length + " produto(s).";
    };
    draw();
    $("#pq").addEventListener("input", function () {
      PS.q = this.value;
      draw();
    });
    $("#pf").addEventListener("change", function () {
      PS.fam = this.value;
      draw();
    });
  }
  function pendFilter(all, tk) {
    return all
      .filter(function (r) {
        if (PS.t && r.t.indexOf(PS.t) < 0) return false;
        if (PS.fam && r.p.familia !== PS.fam) return false;
        if (tk && tk.length) {
          var h = nrm(r.p.c + " " + r.p.n);
          if (
            !tk.every(function (t) {
              return h.indexOf(t) >= 0;
            })
          )
            return false;
        }
        return true;
      })
      .sort(function (a, b) {
        return ncmp(a.p.c, b.p.c);
      });
  }
  function pendXls() {
    var L = pendFilter(pendRows(), tokens(PS.q)),
      head = [
        "Código",
        "Produto",
        "Linha",
        "Família",
        "Pendência",
        "Detalhe",
        "Link da imagem",
        "Link do certificado",
        "Validade do certificado",
      ];
    var rows = [];
    L.forEach(function (r) {
      (PS.t ? [PS.t] : r.t).forEach(function (k) {
        rows.push([
          r.p.c,
          r.p.n,
          r.p.linha || "",
          r.p.familia || "",
          PEND_TIPOS.filter(function (t) {
            return t[0] === k;
          })[0][1],
          pendDesc(r, k),
          r.p.i || "",
          r.p.ce || "",
          (r.p.cm && r.p.cm.val) || "",
        ]);
      });
    });
    writeXlsx("pendencias-catalogo-ilumi-" + new Date().toISOString().slice(0, 10) + ".xlsx", "Pendências", head, rows);
  }

  /* baixa o index.html completo (com os dados atuais) para subir no site próprio */
  function baixarSiteHtml(btn) {
    if (btn) btn.disabled = true;
    buildDoc()
      .then(function (h) {
        h = h.replace(SKEL_OPEN + PAGE_HEAD, SITE_HEAD);
        return saveFile("index.html", new Blob([h], { type: "text/html" }));
      })
      .then(function (ok) {
        if (ok)
          toast(
            "index.html baixado: substitua o arquivo do seu site por ele (as pastas treino/ e marketing/ continuam as mesmas).",
            8000,
          );
      })
      .catch(function () {
        toast("Não foi possível gerar o arquivo.");
      })
      .then(function () {
        if (btn) btn.disabled = false;
      });
  }
  /* acessibilidade e celular: cor da barra do navegador acompanha o fundo do site */
  function themeMeta() {
    try {
      var m = document.querySelector('meta[name="theme-color"]');
      if (!m) {
        m = document.createElement("meta");
        m.name = "theme-color";
        document.head.appendChild(m);
      }
      m.content = getComputedStyle(document.body).backgroundColor;
    } catch (e) {}
  }
  var _applyThemeBase = applyTheme;
  applyTheme = function (t) {
    _applyThemeBase(t);
    themeMeta();
  };

  /* ===================== Produtos de Marketing (brindes, displays, materiais de PDV) ===================== */
  var MP = { q: "" };
  function mpList() {
    return Array.isArray(D.mktProdutos) ? D.mktProdutos : [];
  }
  function mpImg(u) {
    if (!u) return "";
    if (/^data:/.test(u)) return u;
    var id = driveId(u);
    return id ? "https://drive.google.com/thumbnail?id=" + id + "&sz=w800" : u;
  }
  function mpValor(v) {
    return typeof v === "number" && isFinite(v)
      ? v.toLocaleString("pt-BR", { style: "currency", currency: "BRL" })
      : "Valor não informado";
  }
  function mpNum(s) {
    if (typeof s === "number") return s;
    s = String(s == null ? "" : s).replace(/[^\d,.-]/g, "");
    if (!s) return null;
    if (s.indexOf(",") >= 0) s = s.replace(/\./g, "").replace(",", ".");
    var n = parseFloat(s);
    return isFinite(n) ? n : null;
  }
  function mpThumb(m, cls) {
    var u = mpImg(m.img);
    return u
      ? '<img src="' +
          esc(u) +
          '" alt="' +
          esc(m.n) +
          '" width="800" height="800" loading="lazy" decoding="async" referrerpolicy="no-referrer"' +
          (cls ? ' class="' + cls + '"' : "") +
          ">"
      : phHtml("Sem foto");
  }
  function renderMktProd() {
    var L = mpList().filter(function (m) {
      return ADMIN || !m.off;
    });
    $("#app").innerHTML =
      '<section class="mkv"><div class="adm-h" style="padding-top:28px"><div><h1>Produtos de Marketing</h1><p class="sub" style="margin-bottom:0">Brindes, displays e materiais de ponto de venda ILUMI, com código e valor.</p></div>' +
      '<div class="field" style="min-width:260px"><label for="mpq" class="sr">Buscar</label><input id="mpq" type="search" placeholder="Buscar por código ou descrição" value="' +
      esc(MP.q) +
      '"></div></div>' +
      '<div class="mpaviso" role="note">' +
      ic("alert") +
      "<div><b>Confira o estoque antes de oferecer ao cliente.</b> Os itens dependem da disponibilidade no momento do pedido e não é garantido que haverá para todos.</div></div>" +
      '<div class="mpg" id="mpg"></div></section>' +
      footer();
    var draw = function () {
      var tk = tokens(MP.q),
        R = L.filter(function (m) {
          if (!tk.length) return true;
          var h = nrm(m.c + " " + m.n);
          return tk.every(function (t) {
            return h.indexOf(t) >= 0;
          });
        });
      $("#mpg").innerHTML = R.length
        ? R.map(function (m) {
            return (
              '<article class="mpc' +
              (m.off ? " mpoff" : "") +
              '">' +
              (m.off ? '<span class="mpofft">Fora da vitrine</span>' : "") +
              '<button class="mpph" data-act="mpzoom" data-v="' +
              esc(m.c) +
              '" aria-label="Ver ' +
              esc(m.n) +
              '">' +
              mpThumb(m) +
              (m.imgs && m.imgs.length ? '<span class="mpnf">' + (m.imgs.length + 1) + " fotos</span>" : "") +
              '</button><div class="mpb"><span class="code">' +
              esc(m.c) +
              "</span><h3>" +
              esc(m.n) +
              "</h3>" +
              (m.obs ? "<p>" + esc(m.obs) + "</p>" : "") +
              '<b class="mpv' +
              (typeof m.v === "number" ? "" : " off") +
              '">' +
              mpValor(m.v) +
              "</b></div></article>"
            );
          }).join("")
        : '<div class="empty" style="grid-column:1/-1"><h2>' +
          (L.length ? "Nenhum produto encontrado" : "Nenhum produto de marketing cadastrado") +
          "</h2><p>" +
          (L.length
            ? "Tente outro termo de busca."
            : "Os produtos aparecem aqui assim que forem cadastrados pelo painel administrativo.") +
          "</p></div>";
    };
    draw();
    $("#mpq").addEventListener("input", function () {
      MP.q = this.value;
      draw();
    });
  }
  function mpZoom(c) {
    var m = mpList().filter(function (x) {
      return x.c === c;
    })[0];
    if (!m) return;
    var id = driveId(m.img),
      big = m.img ? (id ? "https://drive.google.com/thumbnail?id=" + id + "&sz=w1600" : mpImg(m.img)) : "",
      fotos = [m.img].concat(m.imgs || []).filter(Boolean),
      cur = 0;
    var w = document.createElement("div");
    w.className = "sw";
    w.style.zIndex = 80;
    w.innerHTML =
      '<div class="mod mpmod" role="dialog" aria-modal="true" aria-labelledby="mpzT"><button class="xbtn" data-k="x" aria-label="Fechar">' +
      ic("x") +
      "</button>" +
      '<div class="mpzw"><div class="mpzi">' +
      (big ? '<img src="' + esc(big) + '" alt="' + esc(m.n) + '" referrerpolicy="no-referrer">' : phHtml("Sem foto")) +
      "</div>" +
      (fotos.length > 1
        ? '<div class="s-thumbs" role="group" aria-label="Fotos">' +
          fotos
            .map(function (u, k) {
              return (
                '<button type="button" data-k="ft" data-i="' +
                k +
                '" aria-pressed="' +
                (k === 0) +
                '" aria-label="Foto ' +
                (k + 1) +
                '"><img src="' +
                esc(mpImg(u)) +
                '" alt="" referrerpolicy="no-referrer"></button>'
              );
            })
            .join("") +
          "</div>"
        : "") +
      "</div>" +
      '<div class="mpzb"><span class="s-code">CÓDIGO ' +
      esc(m.c) +
      '</span><h2 id="mpzT">' +
      esc(m.n) +
      "</h2>" +
      (m.obs ? '<p class="note">' + esc(m.obs) + "</p>" : "") +
      '<b class="mpv' +
      (typeof m.v === "number" ? "" : " off") +
      '">' +
      mpValor(m.v) +
      "</b>" +
      '<p class="mpaviso sm">' +
      ic("alert") +
      "<span>Sujeito a estoque: confirme a disponibilidade antes de oferecer.</span></p>" +
      '<div class="matg" style="margin-top:18px">' +
      (m.img
        ? '<button type="button" class="mat ok" data-k="dl"><b>' +
          ic("dl") +
          "Baixar imagem</b><small>Arquivo em alta resolução</small></button>" +
          (id
            ? '<a class="mat ok" href="https://drive.google.com/file/d/' +
              esc(id) +
              '/view" target="_blank" rel="noopener"><b>' +
              ic("image") +
              "Abrir no Google Drive</b><small>Ver o arquivo original</small></a>"
            : '<a class="mat ok" href="' +
              esc(m.img) +
              '" target="_blank" rel="noopener" download><b>' +
              ic("image") +
              "Abrir imagem</b><small>Nova aba</small></a>")
        : '<div class="mat off"><b>' + ic("image") + "Imagem</b><small>Imagem não cadastrada</small></div>") +
      "</div></div></div>";
    function close() {
      w.remove();
      if (!$("#layer").children.length) document.body.style.overflow = "";
    }
    w.addEventListener("click", function (e) {
      var b = e.target.closest("[data-k]");
      if (e.target === w) {
        close();
        return;
      }
      if (!b) return;
      if (b.dataset.k === "x") close();
      if (b.dataset.k === "ft") {
        cur = +b.dataset.i;
        var u = fotos[cur],
          i2 = driveId(u),
          zi = $(".mpzi img", w);
        if (zi) zi.src = i2 ? "https://drive.google.com/thumbnail?id=" + i2 + "&sz=w1600" : mpImg(u);
        $$('[data-k="ft"]', w).forEach(function (x) {
          x.setAttribute("aria-pressed", String(x === b));
        });
        var a = $('a.mat[href*="/file/d/"]', w);
        if (a && i2) a.href = "https://drive.google.com/file/d/" + i2 + "/view";
        return;
      }
      if (b.dataset.k === "dl")
        mpBaixar(cur ? Object.assign({}, m, { img: fotos[cur], n: m.n + " - foto " + (cur + 1) }) : m, b);
    });
    w.addEventListener("keydown", function (e) {
      if (e.key === "Escape") {
        e.stopPropagation();
        close();
      }
    });
    $("#layer").appendChild(w);
    document.body.style.overflow = "hidden";
    $(".xbtn", w).focus();
  }
  function mpBaixar(m, btn) {
    var id = driveId(m.img),
      nome = (m.c + " - " + m.n).replace(/[\\/:*?"<>|]+/g, "").trim();
    if (btn) btn.disabled = true;
    if (/^data:/.test(m.img)) {
      fetch(m.img)
        .then(function (r) {
          return r.blob();
        })
        .then(function (b) {
          return saveFile(nome + ".jpg", b);
        })
        .then(function () {
          if (btn) btn.disabled = false;
        });
      return;
    }
    var src = id ? "https://lh3.googleusercontent.com/d/" + id + "=s0" : m.img;
    fetch(src, { referrerPolicy: "no-referrer" })
      .then(function (r) {
        if (!r.ok) throw 0;
        return r.blob();
      })
      .then(function (b) {
        var ext = /png/.test(b.type) ? "png" : /webp/.test(b.type) ? "webp" : "jpg";
        return saveFile(nome + "." + ext, b);
      })
      .catch(function () {
        if (id) window.open("https://drive.google.com/uc?export=download&id=" + id, "_blank", "noopener");
        else window.open(m.img, "_blank", "noopener");
      })
      .then(function () {
        if (btn) btn.disabled = false;
      });
  }

  /* ---------- painel ---------- */
  var MPA = { q: "" };
  function drawMpAdmin(b) {
    var L = mpList(),
      semImg = L.filter(function (m) {
        return !m.img;
      }).length,
      semVal = L.filter(function (m) {
        return typeof m.v !== "number";
      }).length,
      fora = L.filter(function (m) {
        return m.off;
      }).length;
    b.innerHTML =
      '<div class="adm-h" style="padding-top:0;margin-bottom:16px"><div><h2 style="font-size:22px">Produtos de Marketing</h2><p style="margin:10px 0 4px"><button type="button" class="vsw" role="switch" aria-checked="' +
      mpOn() +
      '" data-act="mpsite"><span></span><em>' +
      (mpOn() ? "Página no ar para os visitantes" : "Página fora do ar (só você vê)") +
      '</em></button></p><p class="note" style="margin:6px 0 0">' +
      L.length +
      " produtos · " +
      (L.length - fora) +
      " na vitrine · " +
      fora +
      " fora da vitrine · " +
      semVal +
      " sem valor · " +
      semImg +
      " sem imagem. Use a chave Vitrine para tirar ou voltar um item conforme o estoque, sem apagar o cadastro. Cadastre um a um ou importe a planilha (colunas Item/Código, Descrição, Valor e, se quiser, Link da imagem).</p></div>" +
      '<div class="frow"><button class="btn btn-g btn-sm" data-act="mpexp">' +
      ic("dl") +
      'Baixar planilha</button><button class="btn btn-g btn-sm" data-act="mpimp">' +
      ic("upload") +
      'Importar planilha</button><button class="btn btn-p" data-act="mpnew">' +
      ic("plus") +
      "Novo produto de marketing</button></div></div>" +
      '<div class="field" style="max-width:380px;margin-bottom:12px"><label for="mpaq">Buscar</label><input id="mpaq" type="search" placeholder="Código ou descrição" value="' +
      esc(MPA.q) +
      '"></div>' +
      '<div class="tblw"><table class="ptable"><thead><tr><th></th><th>Código</th><th>Descrição</th><th>Valor</th><th>Vitrine</th><th></th></tr></thead><tbody id="mpRows"></tbody></table></div>';
    var draw = function () {
      var tk = tokens(MPA.q),
        R = L.filter(function (m) {
          var h = nrm(m.c + " " + m.n);
          return tk.every(function (t) {
            return h.indexOf(t) >= 0;
          });
        });
      $("#mpRows").innerHTML =
        R.map(function (m) {
          return (
            '<tr><td style="width:64px"><span class="mpt">' +
            mpThumb(m) +
            '</span></td><td class="c">' +
            esc(m.c) +
            "</td><td>" +
            esc(m.n) +
            (m.img ? "" : ' <span class="tag warn">Sem imagem</span>') +
            '</td><td class="num" style="white-space:nowrap">' +
            (typeof m.v === "number" ? mpValor(m.v) : '<span class="tag warn">Sem valor</span>') +
            "</td>" +
            '<td><button type="button" class="vsw" role="switch" aria-checked="' +
            !m.off +
            '" data-act="mpvit" data-v="' +
            esc(m.c) +
            '" aria-label="Vitrine ' +
            esc(m.c) +
            '"><span></span><em>' +
            (m.off ? "Fora" : "Na vitrine") +
            "</em></button></td>" +
            '<td class="a"><button class="ibtn" data-act="mpedit" data-v="' +
            esc(m.c) +
            '" aria-label="Editar ' +
            esc(m.c) +
            '">' +
            ic("edit") +
            '</button> <button class="ibtn" data-act="mpdel" data-v="' +
            esc(m.c) +
            '" aria-label="Remover ' +
            esc(m.c) +
            '">' +
            ic("trash") +
            "</button></td></tr>"
          );
        }).join("") || '<tr><td colspan="6" class="note">Nenhum produto.</td></tr>';
    };
    draw();
    $("#mpaq").addEventListener("input", function () {
      MPA.q = this.value;
      draw();
    });
  }
  function mpForm(c) {
    if (!ADMIN) return;
    var m = c
        ? mpList().filter(function (x) {
            return x.c === c;
          })[0]
        : null,
      img = (m && m.img) || "",
      w = document.createElement("div");
    w.className = "sw";
    w.style.zIndex = 90;
    w.innerHTML =
      '<div class="mod" role="dialog" aria-modal="true" aria-labelledby="mpT"><button class="xbtn" data-k="x" aria-label="Fechar">' +
      ic("x") +
      '</button><h2 id="mpT">' +
      (m ? "Editar produto de marketing" : "Novo produto de marketing") +
      '</h2><p class="lead2">' +
      (m ? "Código " + esc(m.c) : "Preencha os dados do item.") +
      "</p>" +
      '<div class="fgrid"><div class="field"><label for="mpc">Código *</label><input id="mpc" maxlength="30" value="' +
      esc(m ? m.c : "") +
      '"><small class="msg" hidden></small></div>' +
      '<div class="field"><label for="mpv">Valor (R$)</label><input id="mpv" name="valor" autocomplete="off" inputmode="decimal" placeholder="0,00" value="' +
      (m && typeof m.v === "number"
        ? m.v.toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })
        : "") +
      '"><small class="msg" hidden></small></div>' +
      '<div class="field full"><label for="mpn">Descrição *</label><input id="mpn" maxlength="140" value="' +
      esc(m ? m.n : "") +
      '"><small class="msg" hidden></small></div>' +
      '<div class="field full"><label class="chk"><input type="checkbox" id="mpvit"' +
      (m && m.off ? "" : " checked") +
      "> <span><b>Mostrar na vitrine</b> · desmarque quando o item estiver sem estoque (o cadastro continua salvo)</span></label></div>" +
      '<div class="field full"><label for="mpo">Observação (opcional)</label><input id="mpo" maxlength="200" placeholder="Ex.: pacote com 50 unidades" value="' +
      esc((m && m.obs) || "") +
      '"></div>' +
      '<div class="field full"><label for="mpl">Imagem: link do Google Drive</label><input id="mpl" placeholder="https://drive.google.com/file/d/…" value="' +
      esc(/^data:/.test(img) ? "" : img) +
      '"><small>Use o link de compartilhamento da imagem (pasta pública). Ou envie a imagem abaixo.</small></div>' +
      '<div class="field full"><label for="mpx">Imagens adicionais (FOTO-B, FOTO-C…)</label><textarea id="mpx" rows="3" placeholder="Um link do Google Drive por linha">' +
      esc(((m && m.imgs) || []).join("\n")) +
      '</textarea><small>Sem limite. Aparecem como miniaturas ao abrir o produto.</small><small class="msg" hidden></small></div>' +
      '<div class="field full"><label for="mpf">Ou enviar imagem</label><div style="display:flex;gap:12px;align-items:center"><span class="imgprev" id="mpp">' +
      (img ? '<img src="' + esc(mpImg(img)) + '" alt="" referrerpolicy="no-referrer">' : ic("image")) +
      '</span><input id="mpf" type="file" accept="image/*"></div></div></div>' +
      '<div class="mfoot"><button class="btn btn-g" data-k="x">Cancelar</button><button class="btn btn-p" data-k="ok">' +
      ic("check") +
      (m ? "Salvar" : "Cadastrar") +
      "</button></div></div>";
    function close() {
      w.remove();
      if (!$("#layer").children.length) document.body.style.overflow = "";
    }
    function err(id, t) {
      var f = $("#" + id, w).closest(".field"),
        g = $(".msg", f);
      g.hidden = !t;
      g.textContent = t || "";
      f.classList.toggle("err", !!t);
    }
    $("#mpf", w).addEventListener("change", function () {
      var f = this.files[0];
      if (!f) return;
      shrinkImg(f, 90000, [800, 640, 480])
        .then(function (d) {
          img = d;
          $("#mpl", w).value = "";
          $("#mpp", w).innerHTML = '<img src="' + d + '" alt="">';
        })
        .catch(function () {
          toast("Não consegui abrir essa imagem. Tente JPG ou PNG.");
        });
    });
    $("#mpl", w).addEventListener("change", function () {
      var u = this.value.trim();
      if (u) {
        img = u;
        $("#mpp", w).innerHTML = '<img src="' + esc(mpImg(u)) + '" alt="" referrerpolicy="no-referrer">';
      }
    });
    w.addEventListener("click", function (e) {
      var b = e.target.closest("[data-k]");
      if (e.target === w) {
        close();
        return;
      }
      if (!b) return;
      if (b.dataset.k === "x") {
        close();
        return;
      }
      var cc = $("#mpc", w).value.trim().toUpperCase(),
        n = $("#mpn", w).value.trim(),
        vs = $("#mpv", w).value.trim(),
        v = vs ? mpNum(vs) : null,
        lk = $("#mpl", w).value.trim();
      ["mpc", "mpn", "mpv"].forEach(function (i) {
        err(i, "");
      });
      if (!cc) return err("mpc", "Informe o código.");
      if (!n) return err("mpn", "Informe a descrição.");
      if (vs && v == null) return err("mpv", "Valor inválido. Ex.: 12,50");
      if (
        mpList().some(function (x) {
          return x.c === cc && (!m || x.c !== m.c);
        })
      )
        return err("mpc", "Já existe um produto com esse código.");
      if (lk && !/^data:/.test(lk) && !isUrl(lk)) return toast("O link da imagem precisa começar com https://");
      var mx = $("#mpx", w)
        .value.split(/\n+/)
        .map(function (s) {
          return s.trim();
        })
        .filter(Boolean);
      if (
        mx.some(function (u) {
          return !isUrl(u);
        })
      )
        return err("mpx", "Cada linha precisa ser um link começando com https://");
      var item = { c: cc, n: n, v: v, img: lk || (/^data:/.test(img) ? img : ""), obs: $("#mpo", w).value.trim() };
      if (!item.obs) delete item.obs;
      if (mx.length) item.imgs = mx;
      if (!$("#mpvit", w).checked) item.off = true;
      var old = mpList(),
        L = m
          ? old.map(function (x) {
              return x.c === m.c ? item : x;
            })
          : old.concat([item]);
      D.mktProdutos = L;
      close();
      publish(m ? "Produto " + cc + " atualizado." : "Produto " + cc + " cadastrado.", "#/admin?tab=mktprod").then(
        function (ok) {
          if (!ok) D.mktProdutos = old;
        },
      );
    });
    w.addEventListener("keydown", function (e) {
      if (e.key === "Escape") {
        e.stopPropagation();
        close();
      }
    });
    $("#layer").appendChild(w);
    document.body.style.overflow = "hidden";
    $(m ? "#mpn" : "#mpc", w).focus();
  }
  function mpVitrine(c) {
    var old = mpList(),
      L = old.map(function (x) {
        if (x.c !== c) return x;
        var y = Object.assign({}, x);
        if (y.off) delete y.off;
        else y.off = true;
        return y;
      }),
      n = L.filter(function (x) {
        return x.c === c;
      })[0];
    if (!n) return;
    D.mktProdutos = L;
    publish(
      n.off ? c + " saiu da vitrine (o cadastro continua salvo)." : c + " voltou para a vitrine.",
      "#/admin?tab=mktprod",
    ).then(function (ok) {
      if (!ok) D.mktProdutos = old;
    });
  }
  function mpDel(c) {
    var m = mpList().filter(function (x) {
      return x.c === c;
    })[0];
    if (!m || !ADMIN) return;
    ask({
      title: "Remover " + m.c + "?",
      text: m.n + " deixa de aparecer em Produtos de Marketing.",
      ok: "Remover",
      danger: true,
    }).then(function (ok) {
      if (!ok) return;
      var old = mpList();
      D.mktProdutos = old.filter(function (x) {
        return x.c !== c;
      });
      publish("Produto " + c + " removido.", "#/admin?tab=mktprod").then(function (r) {
        if (!r) D.mktProdutos = old;
      });
    });
  }
  function mpExport() {
    writeXlsx(
      "produtos-de-marketing-ilumi-" + new Date().toISOString().slice(0, 10) + ".xlsx",
      "Produtos de Marketing",
      ["Código", "Descrição", "Valor Un.", "Vitrine", "Observação", "Link da imagem"],
      mpList().map(function (m) {
        return [
          m.c,
          m.n,
          typeof m.v === "number" ? m.v : "",
          m.off ? "Não" : "Sim",
          m.obs || "",
          /^data:/.test(m.img || "") ? "(imagem enviada pelo painel)" : m.img || "",
        ];
      }),
    );
  }
  function mpImport() {
    var inp = document.createElement("input");
    inp.type = "file";
    inp.accept = ".xlsx,.xls,.csv";
    inp.onchange = function () {
      var f = inp.files[0];
      if (!f) return;
      busy(true, "Lendo a planilha…");
      loadXLSX()
        .then(function (X) {
          return f.arrayBuffer().then(function (ab) {
            var wb = X.read(ab, { type: "array" }),
              out = [];
            wb.SheetNames.forEach(function (sn) {
              var aoa = X.utils.sheet_to_json(wb.Sheets[sn], { header: 1, raw: true, defval: "" });
              if (out.length) return;
              for (var r = 0; r < Math.min(aoa.length, 15); r++) {
                var h = (aoa[r] || []).map(function (x) {
                  return nrm(String(x));
                });
                var ci = h.findIndex(function (x) {
                    return /^(item|cod)/.test(x);
                  }),
                  di = h.findIndex(function (x) {
                    return /^descri/.test(x);
                  });
                if (ci < 0 || di < 0) continue;
                var vi = h.findIndex(function (x) {
                    return /^valor|^preco|^preço/.test(x);
                  }),
                  li = h.findIndex(function (x) {
                    return /link|imagem|foto/.test(x);
                  }),
                  oi = h.findIndex(function (x) {
                    return /^obs/.test(x);
                  }),
                  wi = h.findIndex(function (x) {
                    return /^vitrine/.test(x);
                  });
                aoa.slice(r + 1).forEach(function (row) {
                  var c = String(row[ci] == null ? "" : row[ci])
                      .trim()
                      .toUpperCase(),
                    n = String(row[di] || "").trim();
                  if (!c || !n) return;
                  var o = { c: c, n: n };
                  if (vi >= 0 && row[vi] !== "" && row[vi] != null) o.v = mpNum(row[vi]);
                  if (li >= 0 && isUrl(String(row[li] || "").trim())) o.img = String(row[li]).trim();
                  if (oi >= 0 && String(row[oi] || "").trim()) o.obs = String(row[oi]).trim();
                  if (wi >= 0 && String(row[wi] || "").trim())
                    o.off = /^(n|nao|não|0|fora)/i.test(String(row[wi]).trim());
                  out.push(o);
                });
                break;
              }
            });
            return out;
          });
        })
        .then(function (rows) {
          busy(false);
          if (!rows.length) {
            toast("Não encontrei as colunas Item/Código e Descrição na planilha.", 6000);
            return;
          }
          var cur = mpList(),
            by = {},
            novos = 0,
            alt = 0;
          cur.forEach(function (m) {
            by[m.c] = m;
          });
          var L = cur.map(function (m) {
            return Object.assign({}, m);
          });
          var idx = {};
          L.forEach(function (m, i) {
            idx[m.c] = i;
          });
          rows.forEach(function (r) {
            if (idx[r.c] != null) {
              var m = L[idx[r.c]];
              var ch = false;
              ["n", "v", "img", "obs"].forEach(function (k) {
                if (r[k] !== undefined && r[k] !== null && r[k] !== "" && r[k] !== m[k]) {
                  m[k] = r[k];
                  ch = true;
                }
              });
              if (r.off !== undefined && !!r.off !== !!m.off) {
                if (r.off) m.off = true;
                else delete m.off;
                ch = true;
              }
              if (ch) alt++;
            } else {
              var nv = { c: r.c, n: r.n, v: r.v != null ? r.v : null, img: r.img || "", obs: r.obs };
              if (r.off) nv.off = true;
              L.push(nv);
              idx[r.c] = L.length - 1;
              novos++;
            }
          });
          ask({
            title: "Importar " + rows.length + " itens?",
            text:
              novos +
              " produto(s) novo(s) e " +
              alt +
              " com alteração. Itens que não estão na planilha continuam como estão; valores em branco não apagam o que já existe.",
            ok: "Importar e publicar",
          }).then(function (ok) {
            if (!ok) return;
            var old = cur;
            D.mktProdutos = L;
            publish("Planilha importada: " + novos + " novo(s), " + alt + " alterado(s).", "#/admin?tab=mktprod").then(
              function (r) {
                if (!r) D.mktProdutos = old;
              },
            );
          });
        })
        .catch(function (e) {
          busy(false);
          toast((e && e.message) || "Não foi possível ler a planilha.", 6000);
        });
    };
    inp.click();
  }

  /* ===================== visual moderno: linhas com foto, cards limpos, mosaico ===================== */
  /* grupos e subgrupos: seguem as pastas e subpastas do Google Drive "FOTOS DOS PRODUTOS" */
  function isPT(p) {
    return /(^|\s|-)(PT|PRETA|PRETO)(\s|$|-)/.test(p.n || "");
  }
  var GRUPOS = [
    {
      id: "i9",
      n: "I9",
      l: "I9",
      f: function (p) {
        return p.linha === "I9";
      },
    },
    {
      id: "vivaz",
      n: "Vivaz",
      l: "Vivaz",
      f: function (p) {
        return p.linha === "Vivaz" || p.linha === "Vivaz Preta";
      },
    },
    {
      id: "slim",
      n: "Slim",
      l: "Slim",
      f: function (p) {
        return p.linha === "Slim";
      },
    },
    {
      id: "lev",
      n: "Lev",
      l: "Lev",
      f: function (p) {
        return p.linha === "Lev";
      },
    },
    {
      id: "safira",
      n: "Safira",
      l: "Safira",
      f: function (p) {
        return p.linha === "Safira";
      },
    },
    {
      id: "stylus",
      n: "Stylus",
      l: "Stylus",
      f: function (p) {
        return p.linha === "Stylus";
      },
    },
    {
      id: "sobrepor",
      n: "Sobrepor",
      l: "Sobrepor",
      f: function (p) {
        return p.linha === "Sobrepor";
      },
    },
    {
      id: "ppa",
      n: "Pinos e Adaptadores",
      l: "PPA",
      f: function (p) {
        return p.linha === "PPA" || p.familia === "Plugues e Adaptadores";
      },
    },
    {
      id: "canaletas",
      n: "Canaletas",
      f: function (p) {
        return p.familia === "Canaletas e Conexões";
      },
    },
    {
      id: "caixas",
      n: "Caixas e Quadros",
      f: function (p) {
        return p.familia === "Quadros e Caixas";
      },
    },
    {
      id: "iluminacao",
      n: "Iluminação",
      f: function (p) {
        return p.familia === "Iluminação e Soquetes";
      },
    },
    {
      id: "eletronica",
      n: "Eletrônica",
      f: function (p) {
        return p.familia === "Sensores e Relés" || /^CIGARRA EXTERNA/.test(p.n || "");
      },
    },
    {
      id: "flex",
      n: "Flex",
      f: function (p) {
        return p.familia === "Extensões e Filtros";
      },
    },
    {
      id: "abracadeiras",
      n: "Abraçadeiras",
      f: function (p) {
        return /^AN\d/.test(p.c) || p.categoria === "Abraçadeira";
      },
    },
    {
      id: "conectores",
      n: "Conectores de porcelana",
      f: function (p) {
        return /^CP\d/.test(p.c) || /CONECTOR DE PORCELANA/.test(p.n || "");
      },
    },
    {
      id: "fitas",
      n: "Fitas isolantes",
      f: function (p) {
        return /^FI\d/.test(p.c) || /FITA ISOLANTE/.test(p.n || "");
      },
    },
    { id: "marketing", n: "Marketing", href: "#/mktprod" },
  ];
  /* ordem das subcategorias de cada grupo (nomes das subpastas do Drive) */
  var SUBS = {
    i9: ["Conjuntos montados", "Módulos", "Placas brancas", "Placas pretas"],
    vivaz: ["Conjuntos montados", "Módulos brancos", "Módulos pretos", "Placas brancas", "Placas pretas"],
    slim: [
      "Conjuntos montados",
      "Módulos brancos",
      "Módulos pretos",
      "Placas brancas",
      "Placas pretas",
      "Slim Box",
      "Slim Móveis",
      "Slim Retangular",
    ],
    lev: ["Conjuntos montados brancos", "Conjuntos montados pretos", "Placas brancas", "Placas pretas"],
    safira: ["Conjuntos montados", "Placas brancas", "Placas pretas"],
    stylus: ["Conjuntos montados", "Conjuntos sem placa", "Placas brancas", "Placas pretas"],
    sobrepor: ["Box", "Econômica", "Retangular"],
    canaletas: ["Canaletas", "Semiabertas e fechadas", "Conexões", "Canaletas de piso"],
    iluminacao: ["Luminárias", "Plafons", "Soquetes"],
    eletronica: ["Relês e cigarra", "Sensores de presença"],
    flex: [
      "Extensões compactas",
      "Extensões enroláveis",
      "Extensões play",
      "Cordão prolongador",
      "Filtros de linha",
      "Tomadas em barra",
    ],
  };
  function subOf(g, p) {
    var n = (p.n || "").toUpperCase(),
      c = p.categoria || "",
      pt = isPT(p),
      cj = c === "Conjunto" || /^CJ /.test(n),
      pl = /Placa|Suporte/.test(c) || /^(PLACA|SUPORTE)/.test(n);
    switch (g) {
      case "i9":
        return cj ? "Conjuntos montados" : c === "Módulo" ? "Módulos" : pt ? "Placas pretas" : "Placas brancas";
      case "vivaz":
        return cj
          ? "Conjuntos montados"
          : c === "Módulo"
            ? pt
              ? "Módulos pretos"
              : "Módulos brancos"
            : pt || p.linha === "Vivaz Preta"
              ? "Placas pretas"
              : "Placas brancas";
      case "slim":
        if (/BOX/.test(n)) return "Slim Box";
        if (/RETANG/.test(n)) return "Slim Retangular";
        if (/MOVEIS|MÓVEIS/.test(n)) return "Slim Móveis";
        return cj
          ? "Conjuntos montados"
          : c === "Módulo"
            ? pt
              ? "Módulos pretos"
              : "Módulos brancos"
            : pt
              ? "Placas pretas"
              : "Placas brancas";
      case "lev":
        return pl
          ? pt
            ? "Placas pretas"
            : "Placas brancas"
          : pt
            ? "Conjuntos montados pretos"
            : "Conjuntos montados brancos";
      case "safira":
        return pl ? (pt ? "Placas pretas" : "Placas brancas") : "Conjuntos montados";
      case "stylus":
        if (/SEM PLACA|S\/ PLACA/.test(n)) return "Conjuntos sem placa";
        return pl ? (pt ? "Placas pretas" : "Placas brancas") : "Conjuntos montados";
      case "sobrepor":
        return /BOX|CAIXA/.test(n) ? "Box" : /RETANG/.test(n) ? "Retangular" : "Econômica";
      case "canaletas":
        return c === "Conexão"
          ? "Conexões"
          : /PISO/.test(n)
            ? "Canaletas de piso"
            : /PAINEL|ABERTA|FECHADA/.test(n)
              ? "Semiabertas e fechadas"
              : "Canaletas";
      case "iluminacao":
        return c === "Luminária" ? "Luminárias" : c === "Plafon" ? "Plafons" : "Soquetes";
      case "eletronica":
        return c === "Sensor" ? "Sensores de presença" : "Relês e cigarra";
      case "flex":
        return /FILTRO/.test(n)
          ? "Filtros de linha"
          : /BARRA/.test(n)
            ? "Tomadas em barra"
            : /ENROLA/.test(n)
              ? "Extensões enroláveis"
              : /PROLONGADOR/.test(n)
                ? "Cordão prolongador"
                : /ECONOMICA/.test(n)
                  ? "Extensões play"
                  : "Extensões compactas";
    }
    return "";
  }
  var GS = {};
  function gsOf(p) {
    var r = GS[p.c];
    if (r) return r;
    var gt = (D.gTop || {})[p.c],
      g = gt || "";
    if (!g)
      for (var i = 0; i < GRUPOS.length; i++) {
        var G = GRUPOS[i];
        if (G.f && G.f(p)) {
          g = G.id;
          break;
        }
      }
    return (GS[p.c] = [g, g ? subOf(g, p) : ""]);
  }
  function grpById(id) {
    return GRUPOS.filter(function (g) {
      return g.id === id;
    })[0];
  }
  function grpMatch(id, p) {
    var r = gsOf(p);
    return r[0] === id && (!S.sg || r[1] === S.sg);
  }
  function grpMatchTop(id, p) {
    return gsOf(p)[0] === id;
  }
  var GX_IMG = {};
  function grpThumb(g) {
    if (g.id in GX_IMG) return GX_IMG[g.id];
    var ps = P.filter(function (x) {
        return x.i && grpMatchTop(g.id, x);
      }),
      pref =
        ps.filter(function (x) {
          return isActive(x) && /^CJ (TOMADA|INTER)/.test(x.n);
        })[0] ||
        ps.filter(isActive)[0] ||
        ps[0];
    return (GX_IMG[g.id] = pref || null);
  }
  function subChips() {
    if (!S.g || !SUBS[S.g]) return "";
    var tk = tokens(S.q),
      m = {};
    P.forEach(function (p) {
      if (!baseFilter(p, "g")) return;
      if (tk.length && scoreQ(p, tk) < 0) return;
      var r = gsOf(p);
      if (r[0] === S.g) m[r[1]] = (m[r[1]] || 0) + 1;
    });
    var tot = 0;
    Object.keys(m).forEach(function (k) {
      tot += m[k];
    });
    var L = SUBS[S.g].filter(function (s) {
      return m[s] || S.sg === s;
    });
    if (L.length < 2 && !S.sg) return "";
    return (
      '<div class="subchips" role="group" aria-label="Subcategorias"><button class="sc" data-act="sgrp" data-v="" aria-pressed="' +
      !S.sg +
      '">Todos <i class="num">' +
      tot +
      "</i></button>" +
      L.map(function (s) {
        return (
          '<button class="sc" data-act="sgrp" data-v="' +
          esc(s) +
          '" aria-pressed="' +
          (S.sg === s) +
          '">' +
          esc(s) +
          ' <i class="num">' +
          (m[s] || 0) +
          "</i></button>"
        );
      }).join("") +
      "</div>"
    );
  }
  function grpChips() {
    var tk = tokens(S.q),
      base = P.filter(function (p) {
        return baseFilter(p, "g") && (!tk.length || scoreQ(p, tk) >= 0);
      });
    return GRUPOS.filter(function (g) {
      return !(g.id === "marketing" && !mpOn() && !ADMIN);
    })
      .map(function (g) {
        if (g.href) {
          var m = typeof mpList === "function" ? mpList() : [],
            mi = m.filter(function (x) {
              return x.img;
            })[0];
          return (
            '<a class="lx" href="' +
            g.href +
            '"><span class="lim">' +
            (mi
              ? '<img src="' + esc(mi.img) + '" alt="" loading="lazy" referrerpolicy="no-referrer">'
              : '<i class="dot"></i>') +
            "</span><b>" +
            esc(g.n) +
            '</b><i class="num">' +
            m.length +
            "</i></a>"
          );
        }
        var c = 0;
        base.forEach(function (p) {
          if (grpMatchTop(g.id, p)) c++;
        });
        var on = S.g === g.id,
          p = grpThumb(g);
        return (
          '<button class="lx' +
          (c || on ? "" : " zero") +
          '" data-act="grp" data-v="' +
          g.id +
          '" aria-pressed="' +
          on +
          '" style="' +
          (g.l ? lcStyle(g.l) : "") +
          '"><span class="lim">' +
          (p ? imgHtml(p) : '<i class="dot"></i>') +
          "</span><b>" +
          esc(g.n) +
          '</b><i class="num">' +
          c +
          "</i></button>"
        );
      })
      .join("");
  }
  function card(p) {
    var sel = isSel(p.c);
    return (
      '<article class="card' +
      (sel ? " sel" : "") +
      '" data-c="' +
      esc(p.c) +
      '" style="' +
      lcStyle(p.linha) +
      '">' +
      '<div class="media"><button class="ph" data-act="open" data-c="' +
      esc(p.c) +
      '" tabindex="-1" aria-hidden="true">' +
      imgHtml(p) +
      "</button>" +
      '<button class="pick" data-act="pick" data-c="' +
      esc(p.c) +
      '" aria-pressed="' +
      sel +
      '" aria-label="Selecionar ' +
      esc(p.c) +
      '">' +
      ic("plus", "p") +
      ic("check", "c") +
      "</button>" +
      '<div class="qa"><a class="qb" href="' +
      esc(waUrl(oneMsg(p), "")) +
      '" target="_blank" rel="noopener" data-act="waone" data-c="' +
      esc(p.c) +
      '" aria-label="Enviar ' +
      esc(p.c) +
      ' no WhatsApp">' +
      ic("wa") +
      "<span>WhatsApp</span></a>" +
      '<button class="qb" data-act="pdf" data-c="' +
      esc(p.c) +
      '" aria-label="Baixar ficha técnica de ' +
      esc(p.c) +
      '">' +
      ic("doc") +
      "<span>Ficha</span></button></div></div>" +
      '<button class="open" data-act="open" data-c="' +
      esc(p.c) +
      '" aria-label="Abrir ' +
      esc(p.c) +
      ": " +
      esc(p.n) +
      '">' +
      '<div class="cb"><div class="code">' +
      esc(p.c) +
      '</div><p class="nm">' +
      esc(p.n) +
      '</p><div class="tags">' +
      lineTag(p) +
      (isActive(p) ? "" : '<span class="tag warn">' + esc(p.situacao) + "</span>") +
      certTag(p) +
      (ADMIN && p.cm && certExpired(p.cm)
        ? '<span class="tag warn">Certificado vencido em ' + esc(p.cm.val) + "</span>"
        : "") +
      (p.i
        ? ""
        : '<span class="tag warn" title="Produtos sem foto ficam ocultos para os visitantes">Sem foto · oculto no site</span>') +
      "</div></div></button></article>"
    );
  }
  (function () {
    addEventListener(
      "scroll",
      function () {
        var top = document.querySelector(".top");
        if (top) top.classList.toggle("scrolled", scrollY > 8);
      },
      { passive: true },
    );
  })();

  var PUBLICO = false;
  var SITE_HEAD =
    '<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><meta name="theme-color" content="#031A10"><meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">' +
    PAGE_HEAD +
    "</head><body>";

  start();
})();

(function () {
  function ph() {
    var i = document.querySelector(".tsearch input");
    if (!i) return;
    if (!i.dataset.ph0) i.dataset.ph0 = i.getAttribute("placeholder") || "";
    i.setAttribute("placeholder", innerWidth < 440 ? "" : innerWidth < 640 ? "Buscar" : i.dataset.ph0);
  }
  ph();
  setTimeout(ph, 0);
  setTimeout(ph, 600);
  addEventListener("load", ph);
  addEventListener("hashchange", function () {
    setTimeout(ph, 50);
  });
  addEventListener("resize", ph);
})();
