#!/usr/bin/env python3
"""
Faz o caminho contrário do montar.py: pega um index.html de produção
(por exemplo, o que está no servidor depois de alguém salvar pelo painel)
e atualiza o código-fonte em src/.

    python3 ferramentas/extrair.py caminho/do/index.html            # só os dados
    python3 ferramentas/extrair.py caminho/do/index.html --tudo     # dados + CSS + JS

IMPORTANTE: o painel administrativo grava os DADOS direto no index.html do
servidor. Antes de mexer no código, rode este script com o index.html atual do
servidor para não perder cadastros, fotos, certificados etc. feitos pelo painel.
"""
import base64, gzip, json, os, re, sys

RAIZ = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SRC = os.path.join(RAIZ, 'src')


def main():
    if len(sys.argv) < 2:
        sys.exit(__doc__)
    with open(sys.argv[1], encoding='utf-8') as f:
        s = f.read()
    m = re.search(r'window\.__BP_GZ="([A-Za-z0-9+/=]+)"', s)
    if not m:
        sys.exit('ERRO: não encontrei window.__BP_GZ nesse arquivo.')
    dados = json.loads(gzip.decompress(base64.b64decode(m.group(1))))
    with open(os.path.join(SRC, 'dados', 'dados.json'), 'w', encoding='utf-8') as f:
        json.dump(dados, f, ensure_ascii=False, indent=1)
    print('dados.json atualizado:', len(dados.get('produtos', [])), 'produtos · salvo em',
          (dados.get('meta') or {}).get('atualizadoEm', '?'))

    if '--tudo' in sys.argv:
        css = re.search(r'<style id="bp-css">(.*?)</style><div id="root">', s, re.S)
        app = re.search(r'<script id="bp-app">(.*)</script></body></html>', s, re.S)
        if css:
            open(os.path.join(SRC, 'css', 'estilos.css'), 'w', encoding='utf-8').write(css.group(1))
            print('estilos.css atualizado')
        if app:
            open(os.path.join(SRC, 'js', 'app.js'), 'w', encoding='utf-8').write(app.group(1))
            print('app.js atualizado (rode o prettier se quiser formatar)')


if __name__ == '__main__':
    main()
