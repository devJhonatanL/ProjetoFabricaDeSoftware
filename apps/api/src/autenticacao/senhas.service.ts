import { Injectable } from '@nestjs/common';
import bcrypt from 'bcryptjs';
import { randomBytes } from 'node:crypto';

/** Hash bcrypt das senhas (RN-02). A senha em texto nunca é gravada nem registrada em log. */
@Injectable()
export class SenhasService {
  private readonly custo = Number(process.env.BCRYPT_CUSTO ?? 12);
  /**
   * Hash de uma senha aleatória, usado quando o e-mail não existe: a
   * verificação leva o mesmo tempo e não revela quais e-mails estão cadastrados.
   */
  private readonly hashFicticio = bcrypt.hashSync(randomBytes(16).toString('hex'), this.custo);

  gerarHash(senha: string): Promise<string> {
    return bcrypt.hash(senha, this.custo);
  }

  conferir(senha: string, hash: string | null | undefined): Promise<boolean> {
    return bcrypt.compare(senha, hash ?? this.hashFicticio);
  }
}
