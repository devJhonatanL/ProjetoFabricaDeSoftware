/**
 * Catálogo de mensagens da monografia (Seção 5.2): sucesso (MSGS),
 * confirmação (MSGC) e erro (MSGE). A interface exibe o texto; o código
 * permite testes e tratamento específico.
 */
export const MENSAGENS = {
  'MSGS-01': 'Cadastro realizado com sucesso.',
  'MSGS-02': 'Alterações salvas com sucesso.',
  'MSGS-03': 'Registro inativado com sucesso.',
  'MSGS-04': 'Registro reativado com sucesso.',
  'MSGS-05': 'Ordem de serviço registrada com sucesso.',
  'MSGS-06': 'Atendimento concluído com sucesso.',
  'MSGS-07': 'Visita reagendada com sucesso.',
  'MSGS-08': 'Ordem de serviço agendada com sucesso.',
  'MSGS-09': 'Senha alterada com sucesso.',
  'MSGC-01': 'Deseja inativar este registro? O histórico será preservado.',
  'MSGC-02': 'Deseja reativar este registro?',
  'MSGC-03': 'Deseja cancelar esta ordem de serviço? Informe a justificativa.',
  'MSGC-04': 'Ao selecionar Outros, o funcionário perderá o acesso ao sistema. Deseja continuar?',
  'MSGE-01': 'Preencha o campo obrigatório: {campo}.',
  'MSGE-02': 'Informe um e-mail válido.',
  'MSGE-03': 'Este e-mail já está cadastrado.',
  'MSGE-04': 'Informe um CPF ou CNPJ válido para o tipo de pessoa selecionado.',
  'MSGE-05': 'Este documento já está cadastrado.',
  'MSGE-06': 'Já existe um registro com este nome.',
  'MSGE-07': 'Você não tem permissão para realizar esta operação.',
  'MSGE-08': 'Informe uma senha com pelo menos oito caracteres.',
  'MSGE-09': 'Informe o telefone com DDD.',
  'MSGE-10': 'Informe o endereço de instalação do serviço.',
  'MSGE-11': 'Não foi possível concluir a operação por uma falha no servidor. Tente novamente; se o problema continuar, informe o administrador do sistema.',
  'MSGE-12': 'Selecione um tipo de serviço cadastrado.',
  'MSGE-13': 'Você não pode inativar seu próprio usuário.',
  'MSGE-14': 'Informe um período válido.',
  'MSGE-15': 'Esta mudança de status não é permitida.',
  'MSGE-16': 'Informe os dados de conclusão do atendimento.',
  'MSGE-17': 'Selecione um cliente e um plano cadastrados.',
  'MSGE-18': 'Esta contratação já possui ordens de serviço; cliente e plano não podem ser alterados.',
  'MSGE-19': 'Selecione um serviço contratado ativo deste cliente.',
  'MSGE-20': 'Informe a descrição e uma quantidade maior que zero para o material.',
  'MSGE-21': 'E-mail ou senha inválidos, ou usuário sem acesso ao sistema.',
  'MSGE-22': 'Informe uma data de nascimento válida, que não seja futura.',
  'MSGE-23': 'Não foi possível gerar a impressão ou o PDF. Tente novamente.',
  'MSGE-24': 'Selecione um técnico ativo com perfil Técnico.',
  'MSGE-25': 'A nova senha deve ser diferente da senha temporária.',
  'MSGE-26': 'A confirmação não corresponde à nova senha.',
  'MSGE-27': 'Nenhum registro encontrado para os filtros informados.',
  'MSGE-28': 'Sua sessão expirou. Entre novamente.',
  'MSGE-29': 'Altere a senha temporária para continuar.',
  'MSGE-30': 'O campo {campo} excede o tamanho máximo permitido.',
  'MSGE-31': 'Muitas tentativas. Aguarde um minuto e tente novamente.',
  'MSGE-32': 'Opção inválida para o campo {campo}.',
  'MSGE-33': 'Você não pode alterar o seu próprio perfil de acesso.',
  'MSGE-34': 'Já existe um Administrador cadastrado. O sistema admite somente um.',
  'MSGE-35': 'A data e o horário da visita não podem ser anteriores ao momento atual.',
  'MSGE-36': 'A data e a hora de conclusão não podem ser anteriores ao início do atendimento.',
  'MSGE-37': 'A data e a hora de conclusão não podem ser futuras.',
  'MSGE-38': 'Não foi possível comunicar com o servidor. Verifique a sua conexão e tente novamente.',
  'MSGE-39': 'O banco de dados está indisponível no momento. Tente novamente em alguns minutos.',
  'MSGE-40': 'Os dados informados entram em conflito com outro registro. Atualize a tela e tente novamente.',
  'MSGE-41': 'Os dados informados não atendem às regras do sistema. Revise os campos e tente novamente.',
  'MSGE-42': 'Registro não encontrado. Volte à lista e consulte novamente.',
} as const;

export type CodigoMensagem = keyof typeof MENSAGENS;

export function ehCodigoMensagem(valor: string): valor is CodigoMensagem {
  return Object.hasOwn(MENSAGENS, valor);
}

export function mensagem(codigo: CodigoMensagem, campo?: string): string {
  return MENSAGENS[codigo].replace('{campo}', campo ?? 'campo');
}
