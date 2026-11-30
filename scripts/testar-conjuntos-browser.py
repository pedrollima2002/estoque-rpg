"""Chrome integration checks with a fake Supabase client and product catalog."""
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
import os
from pathlib import Path
import threading
import unittest

from playwright.sync_api import expect, sync_playwright


ROOT = Path(__file__).resolve().parents[1]
MOCK = """
export function createClient() {
  const p = (id, categoria, quantidade, nome='NIKE', cor='BRANCO', tamanho='M', subcategoria='', ativo=true) =>
    ({id,categoria,quantidade,nome,cor,tamanho,subcategoria,ativo,valor_venda:10,estoque_minimo:3});
  const inicial = [
    p('1','CAMISA DRYFIT',5), p('2','SHORT DRYFIT',3), p('3','CAMISA DRYFIT',2,'NIKE','BRANCA','M','MODELO A'),
    p('4','CAMISA DRYFIT',5,'PUMA','AZUL','G'), p('5','SHORT DRYFIT',0,'PUMA','AZUL','G'),
    p('6','SHORT DRYFIT',1,'ADIDAS','CINZA','P'), p('7','CAMISA DRYFIT',1,'SEM MARCA'),
    p('8','CONJUNTOS INTELIGENTES',1), p('9','SHORT TACTEL',3), p('10','SHORT TACTEL',4,'NIKE','PRETO','M','',false)
  ];
  const sessao = {user:{id:'qa',email:'qa@example.test'}};
  const db = JSON.parse(localStorage.getItem('db-ficticio')) ?? {produtos:inicial, historico:[], operacoes:{}};
  window.qa = { db, chamadas:[] };
  return {
    auth:{
      getSession:async()=>({data:{session:sessao}}),
      onAuthStateChange:()=>({data:{subscription:{unsubscribe(){}}}}),
      signOut:async()=>({error:null}),
      signInWithPassword:async()=>({data:{session:sessao}})
    },
    from(tabela){
      let inicio=0, unico=false;
      const q={select:()=>q, order:()=>q, gte:()=>q, eq:()=>q, limit:()=>q,
        maybeSingle:()=>{unico=true;return q;},range:(a)=>{inicio=a;return q;},
        then(resolve){
          const linhas=tabela==='produtos'?db.produtos:tabela==='movimentacoes'?db.historico:[];
          return resolve({data:unico?null:linhas.slice(inicio,inicio+2),count:linhas.length,error:null});
        }};
      return q;
    },
    channel(nome){
      const canal={on:(a,b,cb)=>{if(nome==='produtos-rpg')window.qa.realtime=cb;return canal;},subscribe:()=>canal};
      return canal;
    },
    removeChannel(){},
    async rpc(nome,args){
      if(nome==='verificar_venda_conjunto'){
        return window.qaSemVenda ? {error:{code:'PGRST202'}} : {data:true,error:null};
      }
      window.qa.chamadas.push({nome,args});
      if(nome!=='vender_conjunto') throw Error('RPC inesperada neste teste: '+nome);
      const id=args.p_operacao_id;
      if(db.operacoes[id]) return {data:db.operacoes[id]};
      for(const item of args.p_pecas){
        const peca=db.produtos.find((p)=>p.id===item.id);
        peca.quantidade -= item.quantidade;
        db.historico.push({id:item.id,tipo:'venda',diferenca:-item.quantidade,
          quantidade_anterior:peca.quantidade+item.quantidade,quantidade_nova:peca.quantidade,
          produto_nome:peca.nome,motivo:'Venda de conjunto'});
      }
      const resposta={operacao_id:id,conjuntos:args.p_quantidade,pecas:2*args.p_quantidade};
      db.operacoes[id]=resposta;
      localStorage.setItem('db-ficticio',JSON.stringify(db));
      if(window.qa.perderResposta) return {error:{message:'Failed to fetch'}};
      return {data:resposta};
    }
  };
}
"""


class ServidorSilencioso(SimpleHTTPRequestHandler):
    def log_message(self, *_args):
        pass


class ConjuntosBrowser(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.http = ThreadingHTTPServer(("127.0.0.1", 0), partial(ServidorSilencioso, directory=ROOT))
        threading.Thread(target=cls.http.serve_forever, daemon=True).start()
        cls.addClassCleanup(cls.http.server_close)
        cls.addClassCleanup(cls.http.shutdown)
        cls.url = f"http://127.0.0.1:{cls.http.server_port}/"
        cls.pw = sync_playwright().start()
        cls.addClassCleanup(cls.pw.stop)
        cls.browser = cls.pw.chromium.launch(channel=os.getenv("RPG_BROWSER_CHANNEL", "chrome"))
        cls.addClassCleanup(cls.browser.close)

    def setUp(self):
        self.page = self.browser.new_page(viewport={"width": 1440, "height": 900})
        self.addCleanup(self.page.close)
        self.page.context.grant_permissions(["clipboard-read", "clipboard-write"], origin=self.url.rstrip("/"))
        erros = []
        self.page.on("pageerror", lambda erro: erros.append(str(erro)))
        self.addCleanup(lambda: self.assertEqual(erros, []))
        self.page.route("**/*", self.rota)

    def rota(self, route):
        url = route.request.url
        if "cdn.jsdelivr.net/npm/@supabase/supabase-js" in url:
            route.fulfill(body=MOCK, content_type="application/javascript", headers={"Access-Control-Allow-Origin": "*"})
        elif url.startswith(self.url):
            route.continue_()
        else:
            route.abort()

    def navegar(self, secao):
        self.page.locator(f'[data-section="{secao}"]:visible').first.click()

    def abrir(self, marca=None):
        self.navegar("estoque")
        self.page.locator("[data-abrir-conjuntos]").click()
        if marca:
            self.page.locator(f'[data-marca-conjunto="{marca}"]').click()

    def test_venda_distribuida_duplo_envio_e_retomada_apos_recarregar(self):
        page = self.page
        page.goto(self.url)
        expect(page.locator("#total-pecas")).to_have_text("21")
        self.abrir("NIKE")
        page.locator("[data-vender-conjunto]").click()
        expect(page.locator("#venda-conjunto-previa")).to_contain_text("Camisas: 7 → 6")
        page.locator("#venda-conjunto-quantidade").fill("1.5")
        page.locator("#venda-conjunto-confirmar").click()
        expect(page.locator("#venda-conjunto-erro")).to_be_visible()
        self.assertEqual(page.evaluate("qa.chamadas.length"), 0)
        page.locator("#venda-conjunto-quantidade").fill("2")
        page.locator('[data-peca="1"]').fill("1")
        page.locator('[data-peca="3"]').fill("1")
        page.evaluate("qa.perderResposta=true")
        page.evaluate("""() => {
            const form = document.querySelector('#venda-conjunto-form');
            form.requestSubmit(); form.requestSubmit();
        }""")
        expect(page.locator("#venda-conjunto-erro")).to_contain_text("resultado não foi confirmado")
        pedido = page.evaluate("qa.chamadas[0].args")
        self.assertEqual(page.evaluate("qa.chamadas.length"), 1)
        self.assertEqual(len(pedido["p_pecas"]), 3)
        page.reload()
        self.abrir("NIKE")
        page.locator("#retomar-venda-conjunto").click()
        page.locator("#venda-conjunto-confirmar").click()
        expect(page.locator("#venda-conjunto-dialog")).not_to_be_visible()
        self.assertEqual(page.evaluate("qa.chamadas[0].args"), pedido)
        expect(page.locator(".conjuntos-cartao")).to_contain_text("1 conjunto disponível")
        expect(page.locator("#total-pecas")).to_have_text("17")
        expect(page.locator("#saidas-mes")).to_have_text("-4")
        self.assertEqual(page.evaluate("qa.db.historico.length"), 3)
        page.evaluate("qa.db.produtos.find(p=>p.id==='2').quantidade=0; qa.realtime()")
        expect(page.locator("#conjuntos-status")).to_contain_text("esta marca")
        expect(page.locator("#conjuntos-titulo")).to_have_text("Conjuntos NIKE")

    def test_reposicao_sem_migration_simulacao_filtros_copia_e_layout(self):
        page = self.page
        page.add_init_script("window.qaSemVenda = true;")
        page.goto(self.url)
        self.abrir("NIKE")
        expect(page.locator("[data-vender-conjunto]")).to_be_disabled()
        expect(page.locator("#venda-conjunto-status")).to_contain_text("migração")
        page.locator("#conjuntos-reposicao").click()
        expect(page.locator("#reposicao-resumo")).to_contain_text("Potencial de novos conjuntos: 10")
        expect(page.locator("#reposicao-revisao")).to_contain_text("Cadastros para revisar (1)")
        expect(page.locator("#reposicao-lista article").first).to_contain_text("estoque zero")
        expect(page.locator("#reposicao-lista article").last).to_contain_text("sem cadastro")
        page.locator("#reposicao-nivel").select_option("Alta")
        expect(page.locator("#reposicao-lista article")).to_have_count(1)
        page.locator("[data-simular]").fill("7")
        expect(page.locator("[data-resultado]")).to_contain_text("0 camisas, 2 calções")
        page.locator("[data-limpar]").click()
        expect(page.locator("[data-simular]")).to_have_value("")
        page.locator("#reposicao-selecionar").check()
        page.locator("#reposicao-copiar").click()
        texto = page.evaluate("navigator.clipboard.readText()")
        self.assertIn("PUMA", texto)
        self.assertNotIn("NIKE", texto)
        self.assertEqual(page.evaluate("qa.chamadas.length"), 0)
        for largura in (320, 390, 768, 1024, 1440):
            with self.subTest(largura=largura):
                page.set_viewport_size({"width": largura, "height": 900})
                self.assertTrue(page.evaluate("document.documentElement.scrollWidth <= innerWidth"))
                self.assertTrue(page.locator("#conjuntos-view").evaluate("(el) => el.scrollWidth <= el.clientWidth"))
                self.capturar(f"reposicao-{largura}")

    def test_modal_responsivo_e_navegacao_existente(self):
        page = self.page
        page.goto(self.url)
        self.abrir("NIKE")
        page.locator("[data-vender-conjunto]").click()
        for largura in (320, 390, 768, 1024, 1440):
            with self.subTest(largura=largura):
                page.set_viewport_size({"width": largura, "height": 900})
                dialog = page.locator("#venda-conjunto-dialog")
                self.assertTrue(dialog.evaluate("(el) => el.scrollWidth <= el.clientWidth + 1"))
                expect(page.locator("#venda-conjunto-confirmar")).to_be_visible()
                self.capturar(f"venda-{largura}")
        page.locator("#venda-conjunto-fechar").click()
        page.locator("#voltar-conjuntos-btn").click()
        page.locator("#voltar-conjuntos-btn").click()
        page.locator('[data-category="CONJUNTOS INTELIGENTES"]').click()
        expect(page.locator("#produtos-view")).to_be_visible()
        page.locator("#voltar-categorias-btn").click()
        page.locator("#busca-geral").fill("tactel")
        expect(page.locator("#resultado-geral-view")).to_be_visible()
        page.locator('#estoque-section [data-action="novo-produto"]').click()
        expect(page.locator("#variacoes-dialog")).to_be_visible()
        page.keyboard.press("Escape")
        for secao in ("conferencia", "historico", "arquivados"):
            self.navegar(secao)
            expect(page.locator(f"#{secao}-section")).to_be_visible()
        page.locator("#sair-btn").click()
        expect(page.locator("#login-view")).to_be_visible()
        expect(page.locator("#reposicao-lista article")).to_have_count(0)

    def capturar(self, nome):
        diretorio = os.getenv("RPG_QA_SCREENSHOTS")
        if diretorio:
            Path(diretorio).mkdir(parents=True, exist_ok=True)
            self.page.screenshot(path=Path(diretorio) / f"{nome}.png")


if __name__ == "__main__":
    unittest.main(verbosity=2)
