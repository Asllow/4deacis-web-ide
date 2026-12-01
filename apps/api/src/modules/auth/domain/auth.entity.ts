/**
 * @module @4diac/api/modules/auth/domain/auth.entity
 * @description Entidades puras e interfaces de contratos de domínio para o contexto de Autenticação.
 */

/**
 * Representa um Operador credenciado no domínio do 4diac Web IDE.
 */
export interface IUserEntity {
    /** Identificador único de login do operador. */
    username: string;
    /** Hash criptográfico derivado da senha do operador (formato PHC / KDF de memória difícil). */
    passwordHash: string;
    /** Salt aleatório hexadecimal associado à credencial. */
    salt: string;
    /** Data/hora ISO 8601 de criação do registro. */
    createdAt: string;
}

/**
 * Porta de saída (Repository Port) para persistência de operadores.
 */
export interface IUserRepository {
    /**
     * Busca um operador pelo seu identificador único (`username`).
     *
     * @param username - Nome de usuário a ser localizado.
     * @returns Promessa contendo a entidade `IUserEntity` ou `null` caso não exista.
     */
    findByUsername(username: string): Promise<IUserEntity | null>;

    /**
     * Persiste um novo operador no repositório.
     *
     * @param user - Entidade completa do operador a ser criada.
     * @returns Promessa vazia concluída após a gravação.
     */
    create(user: IUserEntity): Promise<void>;
}

/**
 * Porta de saída (Gateway Port) para derivação e verificação criptográfica de senhas em tempo constante.
 */
export interface IPasswordHasher {
    /**
     * Gera um salt criptográfico aleatório.
     *
     * @returns String hexadecimal representando o salt.
     */
    generateSalt(): string;

    /**
     * Deriva o hash de uma senha em texto plano combinada com um salt.
     *
     * @param password - Senha em texto plano.
     * @param salt - Salt hexadecimal.
     * @returns Hash derivado em formato estruturado PHC.
     */
    hash(password: string, salt: string): string;

    /**
     * Verifica se a senha em texto plano corresponde ao hash armazenado utilizando comparação em tempo constante.
     *
     * @param password - Senha candidata em texto plano.
     * @param storedHash - Hash persistido no banco de dados.
     * @param salt - Salt hexadecimal persistido.
     * @returns `true` se a senha for autêntica.
     */
    verify(password: string, storedHash: string, salt: string): boolean;
}
