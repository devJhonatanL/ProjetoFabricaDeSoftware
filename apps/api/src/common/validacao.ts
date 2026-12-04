import { z } from 'zod';
import { ehCodigoMensagem } from './mensagens.js';
import { ErroApi, ItemErro, itemErro } from './erro-api.js';

/**
 * Valida o corpo com um schema Zod cujas mensagens são códigos do catálogo.
 * Devolve os dados normalizados ou lança 400 com um item por campo inválido.
 *
 * `extras` recebe o corpo bruto e devolve erros que dependem de mais de um
 * campo (ex.: CPF ou CNPJ conforme o tipo de pessoa). Rodam sempre, para que
 * todos os erros apareçam de uma vez; o erro do schema tem prioridade no campo.
 */
export function validar<T extends z.ZodType>(
  schema: T,
  dados: unknown,
  extras?: (bruto: Record<string, unknown>) => ItemErro[],
): z.output<T> {
  const bruto = (dados && typeof dados === 'object' ? dados : {}) as Record<string, unknown>;
  const resultado = schema.safeParse(bruto);

  const porCampo = new Map<string, ItemErro>();
  for (const problema of resultado.success ? [] : resultado.error.issues) {
    const campo = problema.path.map(String).join('.') || undefined;
    const chave = campo ?? '';
    if (porCampo.has(chave)) continue; // primeiro problema de cada campo
    const codigo = ehCodigoMensagem(problema.message) ? problema.message : 'MSGE-01';
    porCampo.set(chave, itemErro(codigo, campo));
  }
  for (const item of extras?.(bruto) ?? []) {
    if (!porCampo.has(item.campo ?? '')) porCampo.set(item.campo ?? '', item);
  }

  if (porCampo.size > 0 || !resultado.success) throw ErroApi.validacao([...porCampo.values()]);
  return resultado.data;
}

/** Campo opcional: vazio ou null equivale a não informado. */
export const opcional = <T extends z.ZodType>(schema: T) =>
  z.preprocess((valor) => (valor === '' || valor === null ? undefined : valor), schema.optional());

/** Mantém somente os dígitos (documentos e telefones podem chegar com máscara). */
export const somenteDigitos = (valor: unknown): string =>
  typeof valor === 'string' ? valor.replace(/\D/g, '') : '';

/** Texto obrigatório: aparado, não vazio e com o tamanho máximo da coluna. */
export const textoObrigatorio = (maximo: number) =>
  z.string({ error: 'MSGE-01' }).trim().min(1, 'MSGE-01').max(maximo, 'MSGE-30');

export const email = () =>
  z
    .string({ error: 'MSGE-01' })
    .trim()
    .min(1, 'MSGE-01')
    .max(254, 'MSGE-30')
    .pipe(z.email('MSGE-02'))
    .transform((valor) => valor.toLowerCase());

/** Telefone com DDD: aceita máscara e grava somente os dígitos (10 ou 11). */
export const telefone = () =>
  z
    .string({ error: 'MSGE-01' })
    .transform((valor) => valor.replace(/\D/g, ''))
    .pipe(z.string().min(1, 'MSGE-01').regex(/^[1-9]{2}[0-9]{8,9}$/, 'MSGE-09'));

/**
 * Senha: mínimo de oito caracteres (MSGE-08). O bcrypt considera apenas os
 * primeiros 72 bytes, então senhas maiores são recusadas em vez de truncadas.
 */
export const senha = () =>
  z
    .string({ error: 'MSGE-01' })
    .min(1, 'MSGE-01')
    .min(8, 'MSGE-08')
    .refine((valor) => Buffer.byteLength(valor, 'utf8') <= 72, 'MSGE-30');

export const opcao = <const T extends readonly [string, ...string[]]>(valores: T) =>
  z.enum(valores, {
    error: (problema) => (problema.input === undefined ? 'MSGE-01' : 'MSGE-32'),
  });

/** IDs BIGINT trafegam como string. Inválido equivale a inexistente. */
export function idDaRota(valor: string): bigint {
  if (!/^[1-9][0-9]{0,17}$/.test(valor)) throw ErroApi.naoEncontrado();
  return BigInt(valor);
}
