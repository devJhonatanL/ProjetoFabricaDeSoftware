import { dataValida, deColunaDate, hojeNoFuso, inicioDoDiaNoFuso, intervaloDoPeriodo, paraColunaDate } from './datas.js';
import { cnpjValido, cpfValido, normalizarDocumento } from './documentos.js';

describe('CPF', () => {
  it.each(['52998224725', '11144477735'])('aceita CPF válido %s', (cpf) => {
    expect(cpfValido(cpf)).toBe(true);
  });

  it.each([
    ['dígito verificador errado', '52998224726'],
    ['todos os dígitos iguais', '11111111111'],
    ['quantidade de dígitos', '5299822472'],
    ['com máscara (deve chegar só com dígitos)', '529.982.247-25'],
  ])('recusa: %s', (_caso, cpf) => {
    expect(cpfValido(cpf)).toBe(false);
  });
});

describe('CNPJ', () => {
  it.each(['11222333000181', '45723174000110'])('aceita CNPJ válido %s', (cnpj) => {
    expect(cnpjValido(cnpj)).toBe(true);
  });

  it('aceita o CNPJ alfanumérico do exemplo oficial da Receita (12.ABC.345/01DE-35)', () => {
    expect(cnpjValido('12ABC34501DE35')).toBe(true);
  });

  it.each([
    ['dígito verificador errado', '11222333000182'],
    ['todos os dígitos iguais', '00000000000000'],
    ['CPF no lugar de CNPJ', '52998224725'],
    ['alfanumérico com dígito verificador errado', '12ABC34501DE36'],
    ['letra na posição dos dígitos verificadores', '12ABC34501DE3A'],
    ['letra minúscula (deve chegar normalizado)', '12abc34501de35'],
  ])('recusa: %s', (_caso, cnpj) => {
    expect(cnpjValido(cnpj)).toBe(false);
  });

  it('normaliza máscara e caixa: 12.abc.345/01de-35 vira 12ABC34501DE35', () => {
    expect(normalizarDocumento('12.abc.345/01de-35')).toBe('12ABC34501DE35');
    expect(normalizarDocumento('529.982.247-25')).toBe('52998224725');
  });
});

describe('Datas sem hora', () => {
  it('rejeita datas que não existem no calendário', () => {
    expect(dataValida('2024-02-29')).toBe(true);
    expect(dataValida('2026-02-29')).toBe(false);
    expect(dataValida('2026-13-01')).toBe(false);
    expect(dataValida('01/02/2000')).toBe(false);
  });

  it('não muda o dia na ida e volta da coluna DATE', () => {
    expect(deColunaDate(paraColunaDate('1990-01-01'))).toBe('1990-01-01');
  });

  it('o período inclui os dois dias inteiros no horário de Brasília', () => {
    const { gte, lt } = intervaloDoPeriodo('2026-11-01', '2026-11-30');
    expect(gte.toISOString()).toBe('2026-11-01T03:00:00.000Z'); // 00:00 em Brasília
    expect(lt.toISOString()).toBe('2026-12-01T03:00:00.000Z'); // início do dia seguinte
    expect(inicioDoDiaNoFuso('2026-12-31').toISOString()).toBe('2026-12-31T03:00:00.000Z');
  });

  it('calcula "hoje" no horário de Brasília, não em UTC', () => {
    // 28/11/2026 às 23h30 em Brasília já é 29/11 em UTC.
    expect(hojeNoFuso(new Date('2026-11-29T02:30:00Z'))).toBe('2026-11-28');
  });
});
