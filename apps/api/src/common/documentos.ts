/**
 * Validação de CPF e CNPJ pelos dígitos verificadores (RN-05), além do
 * formato.
 *
 * CNPJ alfanumérico (decisão do responsável, 28/11/2026; Receita Federal,
 * IN RFB 2.229/2024): as 12 primeiras posições aceitam letras maiúsculas e
 * números, e as 2 últimas (dígitos verificadores) são sempre numéricas. O
 * cálculo é o mesmo módulo 11, com o valor de cada caractere igual ao seu
 * código ASCII menos 48 ('0'..'9' = 0..9, 'A' = 17 … 'Z' = 42). CNPJs só
 * numéricos continuam válidos, pois o resultado é idêntico ao cálculo antigo.
 */
function todosIguais(valor: string): boolean {
  return /^(.)\1+$/.test(valor);
}

function valorDoCaractere(caractere: string): number {
  return caractere.charCodeAt(0) - 48;
}

function digitoVerificador(base: string, pesos: number[]): number {
  const soma = base.split('').reduce((total, caractere, i) => total + valorDoCaractere(caractere) * pesos[i], 0);
  const resto = soma % 11;
  return resto < 2 ? 0 : 11 - resto;
}

/** Mantém letras e números em maiúsculas (remove pontos, barras, hífens e espaços). */
export function normalizarDocumento(valor: unknown): string {
  return typeof valor === 'string' ? valor.replace(/[^0-9A-Za-z]/g, '').toUpperCase() : '';
}

export function cpfValido(cpf: string): boolean {
  if (!/^\d{11}$/.test(cpf) || todosIguais(cpf)) return false;
  const d1 = digitoVerificador(cpf.slice(0, 9), [10, 9, 8, 7, 6, 5, 4, 3, 2]);
  const d2 = digitoVerificador(cpf.slice(0, 10), [11, 10, 9, 8, 7, 6, 5, 4, 3, 2]);
  return cpf.endsWith(`${d1}${d2}`);
}

export function cnpjValido(cnpj: string): boolean {
  if (!/^[0-9A-Z]{12}[0-9]{2}$/.test(cnpj) || todosIguais(cnpj)) return false;
  const d1 = digitoVerificador(cnpj.slice(0, 12), [5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2]);
  const d2 = digitoVerificador(cnpj.slice(0, 13), [6, 5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2]);
  return cnpj.endsWith(`${d1}${d2}`);
}

export const UFS = [
  'AC', 'AL', 'AP', 'AM', 'BA', 'CE', 'DF', 'ES', 'GO', 'MA', 'MT', 'MS', 'MG', 'PA',
  'PB', 'PR', 'PE', 'PI', 'RJ', 'RN', 'RS', 'RO', 'RR', 'SC', 'SP', 'SE', 'TO',
] as const;
