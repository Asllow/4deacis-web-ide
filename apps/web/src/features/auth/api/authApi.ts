/**
 * @module @4diac/web/features/auth/api/authApi
 * @description Serviço cliente HTTP para autenticação e registro de operadores.
 */

import type { IAuthRequestDTO, IAuthResponseDTO } from "@4diac/shared";
import { httpRequest } from "@/shared";

/**
 * Envia credenciais de login ou registro para `/api/auth`.
 *
 * @param payload - Dados do formulário (`mode`, `username`, `password`).
 * @returns Resposta com o `username` autenticado.
 * @throws {Error} Mensagem de erro retornada pelo servidor caso falhe.
 */
export async function authenticateOperator(payload: IAuthRequestDTO): Promise<IAuthResponseDTO> {
    return httpRequest<IAuthResponseDTO>("/api/auth", {
        method: "POST",
        json: payload,
    });
}
