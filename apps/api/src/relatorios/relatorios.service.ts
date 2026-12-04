import { HttpStatus, Injectable, Logger } from '@nestjs/common';
import PDFDocument from 'pdfkit';
import { z } from 'zod';
import type { UsuarioSessao } from '../autenticacao/decoradores.js';
import { dataValida, formatarDataHora, hojeNoFuso, horaNoFuso, intervaloDoPeriodo } from '../common/datas.js';
import { ErroApi, ItemErro, itemErro } from '../common/erro-api.js';
import { mensagem } from '../common/mensagens.js';
import { opcional, validar } from '../common/validacao.js';
import { PrismaService } from '../database/prisma.service.js';
import type { status_os } from '../generated/prisma/enums.js';

export const STATUS_RELATORIO = [
  'ABERTA',
  'AGENDADA',
  'EM_ATENDIMENTO',
  'CONCLUIDA',
  'CANCELADA',
] as const;

const ROTULO_STATUS: Record<status_os, string> = {
  ABERTA: 'Aberta',
  AGENDADA: 'Agendada',
  EM_ATENDIMENTO: 'Em Atendimento',
  CONCLUIDA: 'Concluída',
  CANCELADA: 'Cancelada',
};

/** Tabela 63: datas obrigatórias (MSGE-01); data inválida ou período invertido: MSGE-14. */
const schemaFiltro = z.object({
  dataInicial: z.string({ error: 'MSGE-01' }).min(1, 'MSGE-01').refine(dataValida, 'MSGE-14'),
  dataFinal: z.string({ error: 'MSGE-01' }).min(1, 'MSGE-01').refine(dataValida, 'MSGE-14'),
  // "Todos" (vazio ou TODOS) ou um dos seis status, uma opção por vez.
  status: opcional(
    z.preprocess((valor) => (valor === 'TODOS' ? undefined : valor), opcional(z.enum(STATUS_RELATORIO, { error: 'MSGE-32' }))),
  ),
});

export type FiltroRelatorio = z.output<typeof schemaFiltro>;

export interface LinhaRelatorio {
  numero: string;
  dataAbertura: string;
  cliente: string;
  servicoSolicitado: string;
  status: status_os;
  prioridade: string | null;
  tecnico: string | null;
  dataConclusao: string | null;
  horaConclusao: string | null;
}

export interface Relatorio {
  filtros: { dataInicial: string; dataFinal: string; status: status_os | null };
  totais: Record<status_os, number>;
  total: number;
  itens: LinhaRelatorio[];
  codigo?: 'MSGE-27';
  mensagem?: string;
}

function formatarData(data: string): string {
  const [ano, mes, dia] = data.split('-');
  return `${dia}/${mes}/${ano}`;
}

/**
 * RF-06 / UC-21: resumo das OS pela data de abertura (dias inicial e final
 * incluídos, horário de Brasília) e status opcional. A consulta, a impressão
 * e o PDF usam exatamente esta mesma função, então refletem os mesmos filtros
 * e o mesmo conjunto de dados (não só a página visível).
 */
@Injectable()
export class RelatoriosService {
  private readonly logger = new Logger(RelatoriosService.name);

  constructor(private readonly prisma: PrismaService) {}

  async consultar(consulta: unknown): Promise<Relatorio> {
    const filtro = this.validarFiltro(consulta);
    const os = await this.prisma.ordem_servico.findMany({
      where: {
        data_abertura: intervaloDoPeriodo(filtro.dataInicial, filtro.dataFinal),
        ...(filtro.status ? { status: filtro.status } : {}),
      },
      include: {
        cliente: { select: { nome_ou_razao_social: true } },
        agendamento: { select: { funcionario: { select: { nome: true } } } },
        execucao: { select: { data_conclusao: true } },
      },
      orderBy: [{ data_abertura: 'asc' }, { numero: 'asc' }],
    });

    const totais = Object.fromEntries(STATUS_RELATORIO.map((s) => [s, 0])) as Record<status_os, number>;
    for (const item of os) totais[item.status] += 1;

    const relatorio: Relatorio = {
      filtros: { dataInicial: filtro.dataInicial, dataFinal: filtro.dataFinal, status: filtro.status ?? null },
      totais,
      total: os.length,
      itens: os.map((o) => ({
        numero: o.numero,
        dataAbertura: o.data_abertura.toISOString(),
        cliente: o.cliente.nome_ou_razao_social,
        servicoSolicitado: o.servico_solicitado,
        status: o.status,
        prioridade: o.prioridade,
        tecnico: o.agendamento?.funcionario.nome ?? null,
        dataConclusao: o.execucao?.data_conclusao ? hojeNoFuso(o.execucao.data_conclusao) : null,
        horaConclusao: o.execucao?.data_conclusao ? horaNoFuso(o.execucao.data_conclusao) : null,
      })),
    };
    return os.length > 0 ? relatorio : { ...relatorio, codigo: 'MSGE-27', mensagem: mensagem('MSGE-27') };
  }

  /**
   * UC-21, FA-01: gera o PDF a partir da mesma consulta. Erros de validação
   * seguem o contrato normal (400); falha na geração vira MSGE-23.
   */
  async gerarPdf(consulta: unknown, usuario: UsuarioSessao): Promise<{ nome: string; conteudo: Buffer }> {
    const relatorio = await this.consultar(consulta);
    try {
      const conteudo = await this.desenhar(relatorio, usuario);
      const { dataInicial, dataFinal } = relatorio.filtros;
      return { nome: `relatorio-os_${dataInicial}_a_${dataFinal}.pdf`, conteudo };
    } catch (erro) {
      this.logger.error(`Falha ao gerar o PDF: ${(erro as Error).message}`);
      throw new ErroApi(HttpStatus.INTERNAL_SERVER_ERROR, 'MSGE-23');
    }
  }

  private validarFiltro(consulta: unknown): FiltroRelatorio {
    const filtro = validar(schemaFiltro, consulta);
    if (filtro.dataInicial > filtro.dataFinal) {
      throw ErroApi.validacao([itemErro('MSGE-14', 'dataInicial')] satisfies ItemErro[]);
    }
    return filtro;
  }

  private desenhar(relatorio: Relatorio, usuario: UsuarioSessao): Promise<Buffer> {
    return new Promise((resolver, rejeitar) => {
      const doc = new PDFDocument({ size: 'A4', layout: 'landscape', margin: 36, bufferPages: true });
      const partes: Buffer[] = [];
      doc.on('data', (parte: Buffer) => partes.push(parte));
      doc.on('end', () => resolver(Buffer.concat(partes)));
      doc.on('error', rejeitar);

      doc.info.Title = 'Relatório de ordens de serviço';
      const { dataInicial, dataFinal, status } = relatorio.filtros;
      const larguraUtil = doc.page.width - 72;

      doc.font('Helvetica-Bold').fontSize(16).text('Relatório de ordens de serviço');
      doc.moveDown(0.3).font('Helvetica').fontSize(10);
      doc.text(`Período de abertura: ${formatarData(dataInicial)} a ${formatarData(dataFinal)} (dias incluídos)`);
      doc.text(`Status: ${status ? ROTULO_STATUS[status] : 'Todos'}`);
      doc.text(`Gerado em ${formatarDataHora(new Date())} por ${usuario.nome}`);

      doc.moveDown(0.8).font('Helvetica-Bold').fontSize(12).text('Totais por status');
      doc.moveDown(0.3).font('Helvetica').fontSize(10);
      for (const s of STATUS_RELATORIO) doc.text(`${ROTULO_STATUS[s]}: ${relatorio.totais[s]}`);
      doc.font('Helvetica-Bold').text(`Total: ${relatorio.total}`);

      doc.moveDown(0.8).font('Helvetica-Bold').fontSize(12).text('Ordens de serviço');
      doc.moveDown(0.3).fontSize(9);

      if (relatorio.itens.length === 0) {
        doc.font('Helvetica').text(mensagem('MSGE-27'));
      } else {
        const colunas: [string, number][] = [
          ['Número', 0.12],
          ['Abertura', 0.13],
          ['Cliente', 0.22],
          ['Serviço', 0.16],
          ['Status', 0.13],
          ['Técnico', 0.14],
          ['Conclusão', 0.1],
        ];
        const linha = (valores: string[], negrito: boolean) => {
          if (doc.y > doc.page.height - 60) doc.addPage();
          const y = doc.y;
          let x = 36;
          doc.font(negrito ? 'Helvetica-Bold' : 'Helvetica');
          valores.forEach((valor, i) => {
            const largura = larguraUtil * colunas[i][1];
            doc.text(valor, x, y, { width: largura - 4, lineBreak: false, ellipsis: true });
            x += largura;
          });
          doc.x = 36;
          doc.y = y + 14;
        };
        linha(colunas.map(([titulo]) => titulo), true);
        for (const item of relatorio.itens) {
          linha(
            [
              item.numero,
              formatarDataHora(new Date(item.dataAbertura)),
              item.cliente,
              item.servicoSolicitado,
              ROTULO_STATUS[item.status],
              item.tecnico ?? '—',
              item.dataConclusao ? `${formatarData(item.dataConclusao)} ${item.horaConclusao ?? ''}`.trim() : '—',
            ],
            false,
          );
        }
      }

      // Numeração "Página X de Y" em todas as páginas.
      const paginas = doc.bufferedPageRange();
      for (let i = 0; i < paginas.count; i++) {
        doc.switchToPage(paginas.start + i);
        // O rodapé fica abaixo da margem inferior; sem zerar a margem, o PDFKit
        // abriria uma página nova a cada rodapé.
        doc.page.margins.bottom = 0;
        doc.font('Helvetica').fontSize(8);
        doc.text(`Página ${i + 1} de ${paginas.count}`, 36, doc.page.height - 30, {
          width: larguraUtil,
          align: 'right',
          lineBreak: false,
        });
      }
      doc.end();
    });
  }
}
