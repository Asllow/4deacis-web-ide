/**
 * @module @4diac/api/shared/http/errors
 * @description Hierarquia de erros de domínio, segurança e aplicação para mapeamento semântico em respostas HTTP.
 */

/**
 * Erro base de aplicação com código de status HTTP associado.
 */
export class AppError extends Error {
    public readonly statusCode: number;

    /**
     * Cria uma nova instância de `AppError`.
     *
     * @param message - Mensagem descritiva do erro voltada ao cliente/operador.
     * @param statusCode - Código de status HTTP correspondente (padrão `400`).
     */
    constructor(message: string, statusCode: number = 400) {
        super(message);
        this.name = new.target.name;
        this.statusCode = statusCode;
    }
}

/**
 * Erro lançado quando uma regra de negócio, validação Zod ou proteção anti-SSRF/Injection falha (`HTTP 400`).
 */
export class DomainValidationError extends AppError {
    constructor(message: string) {
        super(message, 400);
    }
}

/**
 * Erro lançado quando as credenciais ou o cookie de sessão do operador são inválidos ou ausentes (`HTTP 401`).
 */
export class UnauthorizedError extends AppError {
    constructor(message: string = "Sessão não autenticada ou expirada. Faça login novamente.") {
        super(message, 401);
    }
}

/**
 * Erro lançado quando o operador autenticado tenta acessar ou modificar recursos pertencentes a outro operador — proteção anti-BOLA (`HTTP 403`).
 */
export class ForbiddenError extends AppError {
    constructor(
        message: string = "Acesso negado: você não possui permissão para acessar ou modificar este recurso."
    ) {
        super(message, 403);
    }
}

/**
 * Erro lançado quando há conflito de estado, como usuário ou identificador já existente (`HTTP 409`).
 */
export class ConflictError extends AppError {
    constructor(message: string) {
        super(message, 409);
    }
}

/**
 * Erro lançado quando o cliente excede o limite de requisições por janela de tempo (`HTTP 429`).
 */
export class TooManyRequestsError extends AppError {
    public readonly retryAfterSeconds: number;

    constructor(
        message: string = "Limite de requisições excedido. Tente novamente em instantes.",
        retryAfterSeconds: number = 60
    ) {
        super(message, 429);
        this.retryAfterSeconds = retryAfterSeconds;
    }
}

/**
 * Erro lançado quando um controlador externo (ESP32 ou escravo Modbus) falha na comunicação (`HTTP 502`).
 */
export class BadGatewayError extends AppError {
    constructor(message: string, statusCode: number = 502) {
        super(message, statusCode);
    }
}

/**
 * Erro lançado quando um controlador externo excede o tempo limite de resposta (`HTTP 504`).
 */
export class GatewayTimeoutError extends AppError {
    constructor(message: string) {
        super(message, 504);
    }
}
