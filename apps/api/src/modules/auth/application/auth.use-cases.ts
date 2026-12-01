/**
 * @module @4diac/api/modules/auth/application/auth.use-cases
 * @description Casos de uso de autenticação e registro de operadores aplicando Inversão de Dependência (SOLID).
 */

import type { IAuthRequestDTO, IAuthResponseDTO } from "@4diac/shared";
import {
    ConflictError,
    DomainValidationError,
    UnauthorizedError,
} from "@/shared/http/errors";
import type { IPasswordHasher, IUserRepository } from "../domain/auth.entity";

/**
 * Caso de Uso responsável por autenticar operadores existentes ou registrar novos operadores.
 */
export class AuthenticateOrRegisterOperatorUseCase {
    private readonly userRepository: IUserRepository;
    private readonly passwordHasher: IPasswordHasher;

    /**
     * Instancia o caso de uso com suas dependências injetadas.
     *
     * @param userRepository - Implementação de persistência de operadores.
     * @param passwordHasher - Serviço criptográfico de derivação e verificação de senhas.
     */
    constructor(userRepository: IUserRepository, passwordHasher: IPasswordHasher) {
        this.userRepository = userRepository;
        this.passwordHasher = passwordHasher;
    }

    /**
     * Executa o fluxo de login ou registro conforme o parâmetro `mode`.
     *
     * @param input - DTO validado contendo `mode`, `username` e `password`.
     * @returns Objeto de confirmação contendo `{ status: "ok", username }`.
     * @throws {DomainValidationError} Se o usuário ou senha estiverem vazios ou a senha tiver menos de 4 caracteres.
     * @throws {ConflictError} Se o modo for `"register"` e o usuário já existir.
     * @throws {UnauthorizedError} Se o modo for `"login"` e o usuário não existir ou a senha não coincidir.
     */
    public async execute(input: IAuthRequestDTO): Promise<IAuthResponseDTO> {
        const mode = input.mode === "register" ? "register" : "login";
        const username = String(input.username || "").trim();
        const password = String(input.password || "");

        if (!username || !password) {
            throw new DomainValidationError("Usuário e senha são obrigatórios.");
        }

        if (password.length < 4) {
            throw new DomainValidationError("A senha deve ter pelo menos 4 caracteres.");
        }

        const existingUser = await this.userRepository.findByUsername(username);

        if (mode === "register") {
            if (existingUser) {
                throw new ConflictError("Este nome de usuário já está cadastrado.");
            }

            const salt = this.passwordHasher.generateSalt();
            const passwordHash = this.passwordHasher.hash(password, salt);

            await this.userRepository.create({
                username,
                passwordHash,
                salt,
                createdAt: new Date().toISOString(),
            });

            return { status: "ok", username };
        }

        if (!existingUser) {
            throw new UnauthorizedError("Credenciais inválidas ou operador não cadastrado.");
        }

        const isValid = this.passwordHasher.verify(
            password,
            existingUser.passwordHash,
            existingUser.salt
        );
        if (!isValid) {
            throw new UnauthorizedError("Credenciais inválidas.");
        }

        return { status: "ok", username: existingUser.username };
    }
}
