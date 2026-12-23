# Banco de Produtos ILUMI — código-fonte

Catálogo online de produtos da ILUMI: busca, fotos, certificados INMETRO, ficha técnica em PDF, seleção de produtos com envio pelo WhatsApp, treinamento, catálogo em PDF e produtos de marketing, mais um painel administrativo para editar tudo.

**Gerador de Artes:** é a tela `#/gerador` (`#/gerador?p=CODIGO` abre em um produto), na seção "Gerador de Artes" do `app.js`. Fica abaixo do menu, em um Shadow DOM com HTML e CSS próprios no mesmo trecho, e lê `D` da memória. O endereço antigo (https://ilumibrasil.github.io/gerador-de-arte/, repositório `gerador-de-arte`) lê o `index.html` daqui: enquanto existir, o bloco `window.__BP_GZ` precisa continuar nesse formato.

**Publicado pelo GitHub Pages:** o `index.html` na raiz deste repositório É o site. Qualquer commit nele entra no ar em 1 a 2 minutos.

O site é **um arquivo único** (CSS, dados e JavaScript dentro do `index.html`). Em `src/` cada parte está separada e formatada, e `ferramentas/montar.py` monta de novo o arquivo único.

> **Quem grava no `index.html`:** o painel administrativo do site (via API do GitHub, com uma chave de acesso) e o Claude (via commits). Antes de editar o código à mão, rode `git pull` e `python3 ferramentas/extrair.py index.html` para trazer para `src/` os dados salvos pelo painel.

---

## 1. Estrutura

```
banco-de-produtos/
├── README.md                ← este arquivo
├── src/
│   ├── head.html            ← <head> da página (título, viewport, fontes)
│   ├── css/estilos.css      ← todo o CSS (~4.000 linhas)
│   ├── js/app.js            ← toda a aplicação, JavaScript puro, sem framework (~10.700 linhas)
│   └── dados/dados.json     ← todos os dados do catálogo (produtos, fotos, certificados…)
├── ferramentas/
│   ├── montar.py            ← src/  →  index.html
│   └── extrair.py           ← index.html  →  src/
├── index.html               ← O SITE (publicado pelo GitHub Pages)
└── .nojekyll                ← publica os arquivos como estão (sem Jekyll)
```

Não há dependências de build: só **Python 3** para os dois scripts. O JavaScript roda direto no navegador (ES5/ES2015, sem transpilar).

## 2. Fluxo de trabalho

```bash
# 0) SEMPRE comece trazendo o que o painel salvou
git pull
python3 ferramentas/extrair.py index.html

# 1) edite src/js/app.js, src/css/estilos.css ou src/head.html

# 2) monte o arquivo único
python3 ferramentas/montar.py          # regrava index.html

# 3) teste localmente
python3 -m http.server 8000            # http://localhost:8000 (o painel cai no modo "baixar index.html")

# 4) publique
git add -A && git commit -m "…" && git push   # entra no ar em 1–2 min
```

> ⚠️ Se o painel salvar algo entre o seu `git pull` e o seu `push`, o push é recusado. Rode `git pull` e o `extrair.py` de novo antes de montar. O histórico do Git guarda todas as versões: para desfazer, basta reverter o commit.

`extrair.py arquivo.html --tudo` também extrai o CSS e o JS (útil se o arquivo do servidor tiver uma versão de código mais nova que a do `src/`). Depois disso, rode `prettier --write src/js/app.js src/css/estilos.css` para formatar de novo.

## 3. Como a página funciona

Formato do `index.html` gerado (as `id` são obrigatórias, o próprio app as lê):

```html
<!doctype html><html><head>…</head><body>
<style  id="bp-css"> …CSS… </style>
<div id="root"></div>
<script id="bp-data">window.__BP_GZ="H4sI…";</script>   ← dados.json em gzip + base64
<script id="bp-app"> …app.js… </script>
</body></html>
```

1. `start()` descompacta `window.__BP_GZ` com `DecompressionStream('gzip')` e coloca os dados na variável global `D`.
2. `boot()` → `join()` monta os índices em memória: `P` (lista de produtos já juntados com foto, certificado, grupo) e `BY` (`Map` código → produto).
3. A navegação é por **hash** (`#/catalogo?g=vivaz&p=7592`). `parseHash()` lê o estado em `S`, e `route()` chama a tela.
4. Toda a interação usa **delegação de eventos**: um único listener de `click` no `document` lê `data-act="…"` e cai no `switch` da seção *ações* (linha ~5480 de `app.js`).

### Rotas

| Hash | Tela | Função |
|---|---|---|
| `#/` | Início | `renderHome()` |
| `#/catalogo` | Catálogo (`q`, `g` grupo, `sg` subgrupo, `cat`, `ord`, `p` produto aberto) | `renderCatalog()`, `openProduct()` |
| `#/selecao` | Minha seleção | `renderSelection()` |
| `#/treinamento` | Treinamento (PowerPoint) | `renderTreinoView()` |
| `#/marketing` | Catálogo de Produtos PDF | `renderMarketing()` |
| `#/mktprod` | Produtos de Marketing (vitrine) | `renderMktProd()` |
| `#/gerador` | Gerador de Artes (`p` produto da arte) | `geradorAbrir()` |
| `#/admin?tab=…` | Painel administrativo | `renderAdmin()` |

### Mapa do `app.js` (linhas aproximadas)

| Linha | Seção |
|---|---|
| 353 | Página: logo, fontes do PDF, `PAGE_HEAD`/`SITE_HEAD` (cabeçalho usado ao republicar) |
| 396 | Utilitários (`$`, `$$`, `esc`, `nrm`, `toast`, `busy`…) |
| 532 | Capacidades (`ADMIN`, `ART`): ver seção 5 |
| 734 | Dados: `D`, `join()`, `P`, `BY` |
| 936 | Minha seleção (`SEL`, `localStorage`) |
| 997 | Estado e rotas (`S`, `parseHash`, `toHash`) |
| 1089 | Busca |
| 1147 | Componentes (card, etiquetas…) |
| 1253 / 1318 / 1517 | Topo / Início / Catálogo |
| 1720 | Página do produto (`openProduct`, `specTable`, `matBtn`) |
| 1997 | **Ficha técnica em PDF** (`drawFicha`, jsPDF + QR Code) |
| 2857 | Minha seleção: Excel, fichas em lote, WhatsApp |
| 3171 | **Publicar** (`gz`, `buildDoc`, `publish`) |
| 3208 | **Salvamento no servidor** (`srvPing`, `srvLogin`, `srvSave`, `srvPublish`) |
| 3531 | Painel administrativo (abas, login `doLogin`) |
| 4619 | Formulário de produto (`openForm`, `saveForm`, `deleteProduct`) |
| 5480 | Ações (`switch` do `data-act`) |
| 6075 | Busca inteligente (sinônimos, sugestões) |
| 6182 | 3D por linha |
| 6264 / 6941 / 8099 | Treinamento em PowerPoint |
| 9344 | Painel: pendências do cadastro |
| 9588 | Produtos de Marketing (vitrine, estoque, planilha) |
| 10259 | Visual moderno (grupos/subgrupos do catálogo `GRUPOS`, `SUBS`) |

## 4. Modelo de dados (`src/dados/dados.json`)

| Chave | Tipo | Conteúdo |
|---|---|---|
| `v` | int | versão do formato (2) |
| `meta` | obj | `atualizadoEm` (ISO, usado no controle de conflito do `salvar.php`), `fonte` |
| `campos` | array(34) | definição dos campos logísticos: `{g: grupo, l: rótulo, u: unidade, k: 'num'|'txt'}` |
| `produtos` | array | um item por produto (abaixo) |
| `imagens` | array | `{c: código, url}`: foto principal (Google Drive) |
| `imgMais` | obj | `código → [urls]`: fotos adicionais (FOTO-B, FOTO-C…) |
| `certificados` | array | `{c, url, obs, num, rev, norma, emi, val, dc, prod}`: certificado INMETRO |
| `gTop` | obj | `código → id do grupo` do catálogo (segue as pastas do Drive) |
| `linhas` | obj | `nome da linha → cor` |
| `linha3d` | obj | `linha → URL do visualizador 3D` |
| `usuarios` | array | logins do painel: `{u, salt, h}`, `h` = PBKDF2-SHA256(senha, salt, 120.000 iterações, 32 bytes) em hex |
| `gh` | obj | repositório onde o painel grava: `{o: dono, r: repositório, b: branch, f: arquivo, dom: domínio próprio}` |
| `mktOff` | bool | `true` = página Produtos de Marketing fora do ar para visitantes |
| `tema`, `hero` | obj | cores, fontes e raio dos cartões (editáveis no painel) |
| `mktProdutos` | array | produtos de marketing: `{c, n, v: valor|null, img, imgs?, obs?, off?: true = fora da vitrine}` |
| `marketing` | array | PDFs da aba Catálogo PDF: `{id, t, d, size, dt, cover (data URI), f: caminho do arquivo}` |
| `treinos` | array | apresentações do Treinamento: `{id, t, d, size, dt, cover, slides, tipo, f}` |

**Produto:**

```json
{
  "c": "7592",                      // código (chave)
  "n": "MODULO HDMI 1.4 19 PINOS VIVAZ",
  "linha": "Vivaz", "familia": "…", "categoria": "Módulo",
  "situacao": "Ativo", "unidade": "PC",
  "ncm": "8517.79.00",              // classificação fiscal (opcional)
  "desc": "…", "carac": "• item\n• item", "aplic": "…",
  "ficha": "",                      // link para ficha externa (opcional)
  "sp": [[0, 0.0159], [1, 0.0279], …]   // [índice em `campos`, valor]
}
```

Regras importantes:

- **Produto sem foto não aparece para visitantes**: `join()` filtra `P` pelos produtos com imagem quando `!ADMIN`. No painel, eles aparecem com o aviso "Sem foto · oculto no site".
- As fotos são links do **Google Drive** (`uc?export=view&id=…`). Se a imagem falhar, o `onerror` troca para `drive.google.com/thumbnail?id=…&sz=w1000`. A pasta do Drive precisa estar compartilhada como "qualquer pessoa com o link".
- Certificado vencido aparece em destaque só no painel.

## 5. Os quatro "modos" de gravação

O painel edita `D` na memória e chama `publish(mensagem, hash, arquivos)`, que monta um HTML novo com `buildDoc()` (lê o CSS e o JS de volta de `#bp-css` e `#bp-app` e recompacta `D`). Daí:

| Modo | Quando | O que acontece |
|---|---|---|
| **GitHub** | o site está em `*.github.io` ou no domínio de `D.gh.dom`, sem `salvar.php` | `ghPublish()` faz `PUT /repos/{o}/{r}/contents/index.html` com a chave (fine-grained token, Contents: read and write) que o administrador cola uma vez e fica em `localStorage` (`bp_ghtok`). Conflito: compara `meta.atualizadoEm` do arquivo remoto com o da página aberta. PDFs e PowerPoints vão por link do Google Drive. |
| **Servidor** | o site está em http(s) e `salvar.php?acao=ping` responde `gravavel: true` | `srvPublish()` envia o HTML (e arquivos extras em partes) para o `salvar.php`, que grava o `index.html` |
| **Download** | não existe `salvar.php` ou ele falhou | o navegador baixa o `index.html` novo, e alguém sobe o arquivo manualmente |
| **Artifact** (`ART`) | a página roda dentro do claude.ai (`window.claude` existe) | a plataforma grava a nova versão; esse código é ignorado fora de lá |

> Consequência: **qualquer CSS ou JS precisa estar dentro de `#bp-css` ou `#bp-app`.** Algo colocado fora dessas tags some no primeiro salvamento pelo painel. O `montar.py` já faz isso certo.

### `salvar.php` (só para hospedagem própria com PHP; não é usado no GitHub Pages)

- Fica na **mesma pasta** do `index.html`. Precisa de PHP 7.4+ com `zlib` e permissão de escrita no `index.html` (644) e na pasta (755).
- Ações: `ping` (GET), `login`, `sair`, `arquivo` (envio em partes para `marketing/` e `treino/`), `salvar`.
- **Login**: confere o login e a senha contra `D.usuarios` do próprio `index.html` atual (mesma PBKDF2 do front-end) e abre uma sessão PHP (cookie `BPILUMI`, HttpOnly, SameSite=Strict). Depois de 5 erros, bloqueia o IP por 5 minutos.
- **Conflito**: o cliente envia `base` = `meta.atualizadoEm` de quando abriu a página. Se o arquivo do servidor tiver outro valor, a resposta é `409`, e o painel pede para recarregar.
- **Backups e registro**: `bp-dados/backups/` (40 versões) e `bp-dados/registro.log`. A pasta tem `.htaccess` com `Require all denied`; em **nginx**, bloqueie `/bp-dados/` na configuração do servidor.

## 6. Login do painel

- A senha nunca fica no código: só o hash PBKDF2 em `D.usuarios`, gerenciado na aba "Logins" do painel (`#/admin?tab=usuarios`).
- No navegador, o login é conferido com WebCrypto (`hashPw`) e a sessão fica em `sessionStorage` (`bp_admin`). Isso só libera a interface. **Quem garante que ninguém grava sem senha é o `salvar.php`.**
- Como o hash está no HTML público, use senhas fortes.

## 7. Bibliotecas externas

Carregadas sob demanda, por CDN, só quando a função é usada:

| Biblioteca | Para quê |
|---|---|
| jsPDF 2.5.1 (cdnjs) | ficha técnica em PDF |
| qrcode-generator 1.4.4 (cdnjs) | QR Codes da ficha |
| SheetJS xlsx 0.18.5 (cdnjs) | exportar e importar Excel |
| JSZip 3.10.1 (cdnjs / jsdelivr) | ler PowerPoint do treinamento e baixar vários arquivos |
| Google Fonts (Montserrat) | fonte do site e das artes; as fontes do PDF estão embutidas em `FONTS_GZ` |

Navegadores suportados: Chrome, Edge, Safari e Firefox atuais (precisa de `CompressionStream`/`DecompressionStream`).

## 8. Armazenamento local (por navegador)

| Chave | Onde | O quê |
|---|---|---|
| `bp_sel` | localStorage | Minha seleção |
| `bp_mats` | localStorage | materiais marcados em "O que enviar" |
| `bp_stats` | localStorage | popularidade (produtos mais vistos), usada em "Mais procurados" |
| `bp_trs` | localStorage | preferências do gerador de treinamento (painel) |
| `bp_ghtok` | localStorage | chave do GitHub do painel (só no computador de quem salvou) |
| `ilumi-gerador-rep`, `-estado`, `-historico` | localStorage | Gerador de Artes: contato do representante, arte em edição e histórico |
| `bp_admin` | sessionStorage | usuário logado no painel |
| `bp_after` | sessionStorage | mensagem a mostrar depois de recarregar após publicar |

## 9. Sugestões de evolução

- Separar os dados (`dados.json`) do HTML e carregá-los com `fetch`, para commits menores e diffs legíveis.
- Separar o `app.js` em módulos (ES modules + um bundler como esbuild ou Vite). O `montar.py` passaria a usar o bundle.
- Hospedar as fotos no próprio repositório ou numa CDN: o Google Drive pode limitar acessos em picos.

## 10. Endereço do site da ILUMI (sem "github" no endereço)

O visitante acessa o site pelo endereço da ILUMI, não pelo `github.io`. No servidor do WordPress, a pasta do Banco de Produtos tem só o arquivo `servidor-ilumi/index.html` deste repositório (a "página ponte"). Ela:

1. busca o `index.html` deste repositório (`raw.githubusercontent.com`, com o GitHub Pages como reserva);
2. troca a si mesma por ele com `document.write`, mantendo o endereço da ILUMI na barra do navegador;
3. marca `window.__BP_GH = 1`, para o painel salvar no GitHub (`ghPublish`) mesmo fora do `github.io`.

A ponte **não precisa ser trocada de novo**: qualquer commit no `index.html` daqui aparece no site em poucos minutos. Se existir um `salvar.php` na pasta, ele é ignorado (o modo GitHub tem prioridade).
