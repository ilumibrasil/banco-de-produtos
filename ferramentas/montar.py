#!/usr/bin/env python3
"""
Monta o site a partir do código-fonte.

    python3 ferramentas/montar.py            ->  index.html (raiz do repositório = site publicado)

Junta src/head.html + src/css/estilos.css + src/dados/dados.json + src/js/app.js
num único index.html (é o formato que vai para o servidor e que o painel
administrativo sabe regravar). Os dados entram compactados (gzip + base64)
em window.__BP_GZ.
"""
import base64, gzip, json, os, re, sys

RAIZ = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SRC = os.path.join(RAIZ, 'src')
SAIDA = os.path.join(RAIZ, 'index.html')


def ler(*p):
    with open(os.path.join(SRC, *p), encoding='utf-8') as f:
        return f.read()


def main():
    head = re.sub(r'>\s*\n\s*<', '><', ler('head.html').strip())
    css = ler('css', 'estilos.css')
    app = ler('js', 'app.js')
    dados = json.loads(ler('dados', 'dados.json'))

    for nome, txt, tag in (('estilos.css', css, 'style'), ('app.js', app, 'script')):
        if re.search(r'</' + tag, txt, re.I):
            sys.exit(f'ERRO: {nome} contém uma tag de fechamento literal. Use "<"+"/script>" no JS.')

    for campo in ('produtos', 'imagens', 'certificados', 'usuarios', 'campos'):
        if campo not in dados:
            sys.exit(f'ERRO: dados.json sem o campo "{campo}".')

    js = json.dumps(dados, ensure_ascii=False, separators=(',', ':')).encode('utf-8')
    b64 = base64.b64encode(gzip.compress(js, 9)).decode('ascii')

    html = (head +
            '<style id="bp-css">' + css + '</style>'
            '<div id="root"></div>'
            '<script id="bp-data">window.__BP_GZ="' + b64 + '";</script>'
            '<script id="bp-app">' + app + '</script>'
            '</body></html>')

    os.makedirs(os.path.dirname(SAIDA), exist_ok=True)
    with open(SAIDA, 'w', encoding='utf-8') as f:
        f.write(html)
    com_foto = {r['c'] for r in dados.get('imagens', []) if r.get('url')}
    visiveis = sum(1 for p in dados['produtos'] if p['c'] in com_foto)
    print(f'OK  {SAIDA}  ({len(html)/1024:.0f} KB · {len(dados["produtos"])} produtos, {visiveis} visíveis no site)')


if __name__ == '__main__':
    main()
