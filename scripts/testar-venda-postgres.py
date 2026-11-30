"""Integration tests for a disposable PostgreSQL database on localhost."""
import concurrent.futures
import json
import os
from pathlib import Path
import subprocess
import threading
import unittest
from uuid import uuid4

import psycopg
from psycopg import sql
from psycopg.types.json import Jsonb


ROOT = Path(__file__).resolve().parents[1]
USER_A = "10000000-0000-0000-0000-000000000001"
USER_B = "10000000-0000-0000-0000-000000000002"
SHIRT = "20000000-0000-0000-0000-000000000001"
SHORT = "20000000-0000-0000-0000-000000000002"
OTHER = "20000000-0000-0000-0000-000000000003"
MODEL = "20000000-0000-0000-0000-000000000004"
IDENTITY = ["nike", "branco", "m"]

FIXTURE = """
do $$ begin
  if not exists (select 1 from pg_roles where rolname = 'anon') then create role anon; end if;
  if not exists (select 1 from pg_roles where rolname = 'authenticated') then create role authenticated; end if;
end $$;
create schema auth;
create function auth.uid() returns uuid language sql stable as
$$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
create function auth.jwt() returns jsonb language sql stable as
$$ select '{"email":"teste@example.test"}'::jsonb $$;
grant usage on schema auth to anon, authenticated;
create table public.produtos (
  id uuid primary key default gen_random_uuid(), nome text not null, categoria text not null,
  subcategoria text default '', descricao text default '', cor text not null, tamanho text default '',
  quantidade integer not null check (quantidade >= 0), valor_venda numeric,
  created_at timestamptz default now(), updated_at timestamptz default now()
);
create table public.movimentacoes (
  id uuid primary key default gen_random_uuid(),
  produto_id uuid references public.produtos(id) on delete set null,
  produto_nome text not null, quantidade_anterior integer not null,
  quantidade_nova integer not null, tipo text not null, usuario_id uuid, usuario_email text,
  created_at timestamptz default now()
);
create publication supabase_realtime for table public.produtos, public.movimentacoes;
"""


def itens(quantidade, *ids):
    return [{"id": id_, "quantidade": quantidade} for id_ in (ids or (SHIRT, SHORT))]


class VendaPostgres(unittest.TestCase):
    banco = "rpg_qa_" + uuid4().hex

    @classmethod
    def conectar(cls, banco=None):
        return psycopg.connect(host="127.0.0.1", port=int(os.getenv("RPG_PG_TEST_PORT", "55437")),
                               user="postgres", dbname=banco or cls.banco, autocommit=True)

    @classmethod
    def setUpClass(cls):
        if os.getenv("RPG_PG_LOCAL_TEST") != "1":
            raise RuntimeError("Use RPG_PG_LOCAL_TEST=1 somente em um PostgreSQL local de testes.")
        with cls.conectar("postgres") as admin:
            admin.execute(sql.SQL("create database {}").format(sql.Identifier(cls.banco)))
        cls.addClassCleanup(cls.remover_banco)
        with cls.conectar() as conn:
            conn.execute(FIXTURE)
            for nome in ("2026-08-15-evolucao-estoque.sql", "2026-09-30-conferencia-por-categoria.sql",
                         "2026-11-30-venda-conjuntos.sql"):
                conn.execute((ROOT / "sql" / nome).read_text(encoding="utf-8"))

    @classmethod
    def remover_banco(cls):
        with cls.conectar("postgres") as admin:
            admin.execute(sql.SQL("drop database {}").format(sql.Identifier(cls.banco)))

    def setUp(self):
        with self.conectar() as conn:
            conn.execute("truncate table public.produtos, public.movimentacoes, public.conferencia_itens, public.operacoes_venda_conjunto")
            conn.execute("""
              insert into public.produtos (id,nome,categoria,subcategoria,cor,tamanho,quantidade,valor_venda)
              values (%s,'NIKE','CAMISA DRYFIT','','BRANCA','M',5,42),
                     (%s,'NIKE','SHORT DRYFIT','','BRANCO','M',5,28),
                     (%s,'NIKE','SHORT TACTEL','','BRANCO','M',7,35),
                     (%s,'NIKE','CAMISA DRYFIT','MODELO A','BRANCO','M',5,50)
            """, (SHIRT, SHORT, OTHER, MODEL))

    def venda(self, quantidade=1, pecas=None, operacao=None, usuario=USER_A, conn=None):
        if conn is None:
            with self.conectar() as sessao:
                return self.venda(quantidade, pecas, operacao, usuario, sessao)
        conn.execute("set role authenticated")
        conn.execute("select set_config('request.jwt.claim.sub', %s, false)", (usuario,))
        return conn.execute("select public.vender_conjunto(%s,%s,%s,%s)", (
            operacao or uuid4(), quantidade, Jsonb(IDENTITY), Jsonb(itens(1) if pecas is None else pecas)
        )).fetchone()[0]

    def estado(self):
        with self.conectar() as conn:
            produtos = conn.execute("select quantidade, valor_venda from public.produtos order by id").fetchall()
            movimentos = conn.execute("select tipo, diferenca, motivo from public.movimentacoes order by produto_id").fetchall()
            operacoes = conn.execute("select count(*) from public.operacoes_venda_conjunto").fetchone()[0]
        return produtos, movimentos, operacoes

    def test_venda_individual_por_conjunto_e_repeticao_idempotente(self):
        operacao = uuid4()
        resultado = self.venda(operacao=operacao)
        self.assertEqual(resultado["pecas"], 2)
        self.assertEqual(self.venda(pecas=list(reversed(itens(1))), operacao=operacao), resultado)
        self.assertEqual(self.venda(operacao=operacao, usuario=USER_B)["pecas"], 2)
        saldos, movimentos, operacoes = self.estado()
        self.assertEqual(saldos, [(3, 42), (3, 28), (7, 35), (5, 50)])
        self.assertEqual(len(movimentos), 4)
        self.assertTrue(all(tipo == "venda" and delta == -1 and str(operacao) in motivo
                            for tipo, delta, motivo in movimentos))
        self.assertEqual(operacoes, 2)
        with self.assertRaises(psycopg.errors.InvalidParameterValue):
            self.venda(2, itens(2), operacao)
        self.assertEqual(self.estado(), (saldos, movimentos, operacoes))

    def test_venda_distribuida_em_modelos(self):
        pecas = itens(1, SHIRT) + itens(2, MODEL) + itens(3, SHORT)
        self.assertEqual(self.venda(3, pecas)["pecas"], 6)
        saldos, movimentos, _ = self.estado()
        self.assertEqual(saldos, [(4, 42), (2, 28), (7, 35), (3, 50)])
        self.assertEqual([m[1] for m in movimentos], [-1, -3, -2])
        with self.conectar() as conn:
            linha = conn.execute("""
                select produto_id::text, produto_nome, produto_categoria, produto_subcategoria,
                       produto_cor, produto_tamanho, quantidade_anterior, quantidade_nova,
                       usuario_id::text, created_at is not null
                from public.movimentacoes where produto_id = %s
            """, (MODEL,)).fetchone()
            self.assertEqual(linha, (MODEL, "NIKE", "CAMISA DRYFIT", "MODELO A", "BRANCO", "M", 5, 3, USER_A, True))

    def test_mesmo_identificador_enviado_simultaneamente(self):
        operacao = uuid4()
        barreira = threading.Barrier(2, timeout=5)

        def executar(_):
            barreira.wait()
            return self.venda(2, itens(2), operacao)

        with concurrent.futures.ThreadPoolExecutor(2) as executor:
            resultados = list(executor.map(executar, (0, 1)))
        self.assertEqual(resultados[0], resultados[1])
        produtos, movimentos, operacoes = self.estado()
        self.assertEqual(produtos[:2], [(3, 42), (3, 28)])
        self.assertEqual(len(movimentos), 2)
        self.assertEqual(operacoes, 1)

    def test_rejeicoes_preservam_todo_o_estoque(self):
        inicial = self.estado()
        for quantidade, pecas in (
            (0, itens(1)), (-1, itens(1)), (1.5, itens(1)), (6, itens(6)),
            (1, itens(1, SHIRT, SHIRT)), (2, itens(1, SHIRT) + itens(2, SHORT)),
            (2, itens(1, SHIRT) + itens(1, MODEL)), (1, itens(1, SHIRT, OTHER)),
            (1, itens(1, SHIRT, str(uuid4()))), (1, itens(1.5)), (1, itens(-1)),
            (1, itens(0)), (1, []),
        ):
            with self.subTest(quantidade=quantidade, pecas=pecas):
                with self.assertRaises(psycopg.Error):
                    self.venda(quantidade, pecas)
                self.assertEqual(self.estado(), inicial)
        with self.assertRaises(psycopg.errors.InsufficientPrivilege):
            self.venda(usuario="")
        for mudanca, restauracao in (
            ("ativo=false, arquivado_em=now()", "ativo=true, arquivado_em=null"),
            ("nome='ADIDAS'", "nome='NIKE'"), ("cor='OFF WHITE'", "cor='BRANCO'"),
            ("tamanho='GG'", "tamanho='M'"), ("categoria='SHORT TACTEL TESTE'", "categoria='SHORT DRYFIT'"),
        ):
            with self.subTest(mudanca=mudanca), self.conectar() as conn:
                conn.execute("update public.produtos set " + mudanca + " where id=%s", (SHORT,))
                with self.assertRaises(psycopg.errors.InvalidParameterValue):
                    self.venda()
                conn.execute("update public.produtos set " + restauracao + " where id=%s", (SHORT,))
                self.assertEqual(self.estado(), inicial)

    def test_rollback_quando_segunda_movimentacao_falha(self):
        inicial = self.estado()
        with self.conectar() as conn:
            conn.execute(f"""
                create function public.falhar_segunda() returns trigger language plpgsql as $$
                begin
                  if new.produto_id = '{SHORT}' then raise exception 'Falha controlada'; end if;
                  return new;
                end $$;
                create trigger falhar_segunda before insert on public.movimentacoes
                  for each row execute function public.falhar_segunda();
            """)
            try:
                with self.assertRaisesRegex(psycopg.Error, "Falha controlada"):
                    self.venda()
                self.assertEqual(self.estado(), inicial)
            finally:
                conn.execute("drop trigger falhar_segunda on public.movimentacoes; drop function public.falhar_segunda()")

    def test_concorrencia_entre_vendas_e_com_baixa_individual(self):
        for individual in (False, True):
            with self.subTest(individual=individual):
                self.setUp()
                with self.conectar() as conn:
                    conn.execute("update public.produtos set quantidade=2 where id in (%s,%s)", (SHIRT, SHORT))
                barreira = threading.Barrier(2, timeout=5)

                def executar(index):
                    with self.conectar() as conn:
                        barreira.wait()
                        try:
                            if index and individual:
                                conn.execute("set role authenticated")
                                conn.execute("select set_config('request.jwt.claim.sub',%s,false)", (USER_B,))
                                conn.execute("select public.movimentar_estoque(%s,-2,'venda','')", (SHIRT,))
                            else:
                                self.venda(2, itens(2), usuario=USER_B if index else USER_A, conn=conn)
                            return "ok"
                        except psycopg.errors.NumericValueOutOfRange:
                            return "insuficiente"

                with concurrent.futures.ThreadPoolExecutor(2) as executor:
                    self.assertCountEqual(list(executor.map(executar, (0, 1))), ["ok", "insuficiente"])
                produtos, movimentos, _ = self.estado()
                self.assertEqual(produtos[0][0], 0)
                self.assertIn(produtos[1][0], (0, 2))
                self.assertEqual(sum(-m[1] for m in movimentos), 4 - produtos[1][0])

    def test_permissoes_e_paridade_javascript(self):
        amostras = [
            [" Únder  Armour ", " Camisa Dry-Fit ", "", " Brânca ", " MéDIO "],
            ["Nike", "short dry fit", "", "Vermelha", "gg"],
            ["Nike", "short dryfit", "", "Azul\u00a0Marinho", "gg"],
            ["Nike", "short dryfit", "", "Azul Claro", "gg"],
            ["A&B <SÉRIE>", "short dryfit", "", "Preta", "G"],
            ["ØRBIT Ł", "short dryfit", "", "Preta", "G"],
            ["ΟΣ", "short dryfit", "", "Preta", "G"],
            ["Nike Air", "short dryfit", "", "Off White", "G"],
            ["Sem marca", "short dryfit", "", "roxa", "p"],
            ["Camisa Nike", "camisa dryfit", "", "amarela", "p"],
            ["Nike", "camisa dryfit", "regata feminina", "amarela", "p"],
            ["Nike", "poliamida", "", "amarela", "p"],
            ["Nike", "DRYFIT", "", "amarela", "p"],
            ["Nike", "short dryfit", "", "", "p"],
            ["Nike", "short dryfit", "", "roxa", ""],
        ]
        script = """
          import { classificarPeca } from './js/conjuntos.js';
          const dados = JSON.parse(process.argv[1]);
          console.log(JSON.stringify(dados.map(([nome, categoria, subcategoria, cor, tamanho]) => {
            const p = classificarPeca({ nome, categoria, subcategoria, cor, tamanho, quantidade: 1 });
            return p.tipo ? { tipo: p.tipo, identidade: [p.marca, p.cor, p.tamanho] } : null;
          })));
        """
        js = json.loads(subprocess.check_output(
            ["node", "--input-type=module", "-e", script, json.dumps(amostras)], cwd=ROOT, encoding="utf-8"))
        with self.conectar() as conn:
            pg = [conn.execute("select public.classificar_peca_conjunto(%s,%s,%s,%s,%s)", item).fetchone()[0]
                  for item in amostras]
            self.assertEqual(pg, js)
            conn.execute("set role anon")
            with self.assertRaises(psycopg.errors.InsufficientPrivilege):
                conn.execute("select public.verificar_venda_conjunto()")
            with self.assertRaises(psycopg.errors.InsufficientPrivilege):
                conn.execute("select public.vender_conjunto(null,1,'[]','[]')")
            conn.execute("set role authenticated")
            conn.execute("select set_config('request.jwt.claim.sub', %s, false)", (USER_A,))
            self.assertTrue(conn.execute("select public.verificar_venda_conjunto()").fetchone()[0])
            with self.assertRaises(psycopg.errors.InsufficientPrivilege):
                conn.execute("select * from public.operacoes_venda_conjunto")
            with self.assertRaises(psycopg.errors.InsufficientPrivilege):
                conn.execute("update public.produtos set quantidade=99")


if __name__ == "__main__":
    unittest.main(verbosity=2)
