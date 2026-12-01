/**
 * @module @4diac/shared/constants/block-schema
 * @description Especificação canônica dos Function Blocks IEC 61499 suportados pelo runtime ESP32
 * e valores padrão inteligentes para instanciação de blocos na malha de controle.
 */

import { encodeUtf8Base64 } from "../utils/base64";

/**
 * Código-fonte Lua padrão carregado ao instanciar um bloco `Sandbox` (Máquina Virtual Lua).
 */
export const DEFAULT_LUA_SCRIPT =
    "-- Escreva seu script Lua aqui\n\nfunction tick(in0)\n    return in0 * 2\nend";

/**
 * Contrato estrutural de definição de um tipo de Function Block segundo a norma IEC 61499.
 */
export interface IBlockSchema {
    /** Categoria funcional para agrupamento no catálogo (ex.: "Timers", "Eventos", "IO", "Math", "Redes"). */
    category: string;
    /** Descrição técnica resumida do comportamento do bloco no runtime C++/FreeRTOS. */
    description: string;
    /** Portas de entrada de eventos (Event Inputs - ex.: `REQ`, `SEND`). */
    events_in: string[];
    /** Portas de saída de eventos (Event Outputs - ex.: `CNF`, `IND`, `EV_OUT`). */
    events_out: string[];
    /** Portas de entrada de dados (Data Inputs - ex.: `DUTY_CYCLE`, `IN_1`). */
    data_in: string[];
    /** Portas de saída de dados (Data Outputs - ex.: `DATA_OUT`, `ANGLE`, `OUT`). */
    data_out: string[];
    /** Mapa de parâmetros estáticos de configuração do bloco e seus respectivos tipos primitivos. */
    config: Record<string, string>;
    /** Valores iniciais padrão específicos por tipo de bloco (prioritários em `getSmartDefault`). */
    defaults?: Record<string, string | number | boolean>;
    /** Descrições persistentes de auxílio por parâmetro de configuração para exibição no painel de propriedades. */
    configDescriptions?: Record<string, string>;
}

const S7_CONFIG_DESCRIPTIONS: Record<string, string> = {
    target_ip: "IPv4 do CLP Siemens S7",
    port: "Porta ISO-on-TCP (RFC 1006)",
    rack: "Rack do CLP",
    slot: "Slot da CPU (ex.: 2 no S7-300/400, 1 no S7-1200/1500)",
    tag: "Endereço da tag S7 (case-insensitive: IX0.0, QX0.2, IB0, IW276, QW272, MD40, DB1.DBX4.1, DB1.DBW6, etc.)",
    verify_write:
        "Executa read-back automático em tags B/W/D após a escrita para diagnóstico no serial",
};

/**
 * Catálogo imutável de todos os Function Blocks IEC 61499 disponíveis na plataforma.
 */
export const BLOCK_SCHEMA: Record<string, IBlockSchema> = {
    ECycle: {
        category: "Timers",
        description: "Gera pulsos de evento em intervalos regulares.",
        events_in: ["START", "STOP"],
        events_out: ["EO"],
        data_in: [],
        data_out: [],
        config: { period_ms: "number", auto_start: "boolean", fire_on_start: "boolean" },
        defaults: { period_ms: 1000, auto_start: true, fire_on_start: false },
        configDescriptions: {
            period_ms: "Intervalo entre disparos consecutivos de EO em milissegundos.",
            auto_start: "Inicia o ciclo automaticamente no deploy, sem aguardar evento START.",
            fire_on_start: "Dispara EO imediatamente em t = 0 ao receber START.",
        },
    },
    ERandomCycle: {
        category: "Timers",
        description:
            "Gera eventos aperiódicos com intervalo aleatório uniforme [min_s, max_s] via TRNG por hardware.",
        events_in: ["START", "STOP"],
        events_out: ["EO"],
        data_in: [],
        data_out: ["ETA_OUT", "ELAPSED_OUT"],
        config: {
            min_s: "number",
            max_s: "number",
            step_s: "number",
            auto_start: "boolean",
            fire_on_start: "boolean",
        },
        defaults: {
            min_s: 1,
            max_s: 30,
            step_s: 1,
            auto_start: false,
            fire_on_start: true,
        },
        configDescriptions: {
            min_s: "Limite inferior do intervalo aleatório em segundos.",
            max_s: "Limite superior do intervalo aleatório em segundos.",
            step_s: "Passo de discretização em segundos: step_s = 0 sorteia continuamente em milissegundos e step_s > 0 (ex.: 1) sorteia múltiplos discretos dentro de [min_s, max_s].",
            auto_start: "Inicia o ciclo automaticamente no deploy, sem aguardar evento START.",
            fire_on_start: "Dispara EO imediatamente em t = 0 ao receber START.",
        },
    },
    EFuncCycle: {
        category: "Timers",
        description:
            "Gera eventos com intervalo calculado por expressão matemática TinyExpr usando k, eta e t.",
        events_in: ["START", "STOP"],
        events_out: ["EO"],
        data_in: [],
        data_out: ["ETA_OUT", "ELAPSED_OUT"],
        config: {
            expression: "string",
            min_s: "number",
            max_s: "number",
            auto_start: "boolean",
            fire_on_start: "boolean",
        },
        defaults: {
            expression: "1 + k",
            min_s: 1,
            max_s: 30,
            auto_start: false,
            fire_on_start: true,
        },
        configDescriptions: {
            expression:
                "Expressão matemática TinyExpr com variáveis k (índice da amostra 0, 1, 2...), eta (intervalo anterior em s) e t (tempo decorrido em s); resultado sempre limitado entre min_s e max_s.",
            min_s: "Limite inferior de saturação do intervalo calculado em segundos.",
            max_s: "Limite superior de saturação do intervalo calculado em segundos.",
            auto_start: "Inicia o ciclo automaticamente no deploy, sem aguardar evento START.",
            fire_on_start: "Dispara EO imediatamente em t = 0 ao receber START.",
        },
    },
    EDelay: {
        category: "Timers",
        description:
            "Temporizador one-shot IEC 61499 (E_DELAY): emite EO uma única vez após dt_ms do START.",
        events_in: ["START", "STOP"],
        events_out: ["EO"],
        data_in: [],
        data_out: [],
        config: { dt_ms: "number" },
        defaults: { dt_ms: 1000 },
        configDescriptions: {
            dt_ms: "Atraso em milissegundos entre START e a emissão única de EO.",
        },
    },
    ESwitch: {
        category: "Eventos",
        description:
            "Desvio condicional de eventos IEC 61499 (E_SWITCH): roteia EI para EO1 se G >= 0.5, ou EO0 caso contrário.",
        events_in: ["EI"],
        events_out: ["EO1", "EO0"],
        data_in: ["G"],
        data_out: [],
        config: {},
    },
    ESelect: {
        category: "Eventos",
        description:
            "Seletor condicional estrito IEC 61499 (E_SELECT): repassa EI0 se G < 0.5 ou EI1 se G >= 0.5.",
        events_in: ["EI0", "EI1"],
        events_out: ["EO"],
        data_in: ["G"],
        data_out: [],
        config: {},
    },
    EMux: {
        category: "Eventos",
        description:
            "Extensão 4deiacs: multiplexador de dados orientado a eventos (EI_k copia IN_k para OUT e emite EO).",
        events_in: ["EI_0", "EI_N..."],
        events_out: ["EO"],
        data_in: ["IN_0", "IN_N..."],
        data_out: ["OUT"],
        config: { num_in: "number" },
        defaults: { num_in: 2 },
        configDescriptions: {
            num_in: "Quantidade de canais pareados EI_k / IN_k (faixa suportada: 2 a 8).",
        },
    },
    ESR: {
        category: "Eventos",
        description:
            "Flip-Flop biestável IEC 61499 (E_SR): S seta Q=1, R reseta Q=0 e emite EO apenas na mudança de estado.",
        events_in: ["S", "R"],
        events_out: ["EO"],
        data_in: [],
        data_out: ["Q"],
        config: { initial_q: "boolean" },
        defaults: { initial_q: false },
        configDescriptions: {
            initial_q:
                "Estado lógico inicial da saída Q ao iniciar o bloco (false = 0, true = 1).",
        },
    },
    ETrig: {
        category: "Eventos",
        description:
            "Detector de borda IEC 61499 (E_R_TRIG / E_F_TRIG): emite EO apenas quando QI cruza 0.5.",
        events_in: ["EI", "R"],
        events_out: ["EO"],
        data_in: ["QI"],
        data_out: [],
        config: { edge: "string" },
        defaults: { edge: "rising" },
        configDescriptions: {
            edge: "Tipo de borda detectada quando QI cruza o limiar 0.5.",
        },
    },
    AnalogInput: {
        category: "IO",
        description: "Lê o valor bruto de um pino ADC.",
        events_in: ["REQ"],
        events_out: ["CNF"],
        data_in: [],
        data_out: ["DATA_OUT"],
        config: { adc_unit: "number", adc_channel: "number" },
    },
    PwmOutput: {
        category: "IO",
        description: "Gera sinal PWM pelo hardware LEDC.",
        events_in: ["REQ"],
        events_out: ["CNF"],
        data_in: ["DUTY_CYCLE"],
        data_out: [],
        config: { gpio: "number", freq: "number" },
    },
    McpwmMotor: {
        category: "IO",
        description: "Aciona ponte H usando MCPWM (Ponto Flutuante -100 a 100).",
        events_in: ["REQ"],
        events_out: ["CNF"],
        data_in: ["DUTY_CYCLE"],
        data_out: [],
        config: {
            timer_group: "number",
            gpio_pwm_a: "number",
            gpio_pwm_b: "number",
            freq: "number",
        },
        defaults: {
            timer_group: 0,
            gpio_pwm_a: 15,
            gpio_pwm_b: 16,
            freq: 20000,
        },
    },
    EncoderInput: {
        category: "IO",
        description:
            "Lê pulsos de quadratura (fase A e B) para controle de posição/ângulo em radianos.",
        events_in: ["REQ"],
        events_out: ["CNF"],
        data_in: [],
        data_out: ["ANGLE"],
        config: {
            gpio_a: "number",
            gpio_b: "number",
            ppr: "number",
            high_limit: "number",
            low_limit: "number",
        },
    },
    MathNode: {
        category: "Math",
        description: "Processa cálculos matemáticos estáticos em C++ via TinyExpr.",
        events_in: ["REQ"],
        events_out: ["CNF"],
        data_in: ["IN_1", "IN_2", "IN_3", "IN_4"],
        data_out: ["OUT"],
        config: { expression: "string" },
        defaults: { expression: "IN_1 + IN_2" },
        configDescriptions: {
            expression:
                "Expressão matemática TinyExpr usando IN_1..IN_4 (ex.: (IN_1 - IN_2) * 0.5 + 10)",
        },
    },
    Sandbox: {
        category: "Math",
        description:
            "Máquina Virtual Lua para controle complexo (LQR, PID). Entradas e saídas de dados são dinâmicas.",
        events_in: ["REQ"],
        events_out: ["CNF"],
        data_in: ["IN_0", "IN_N..."],
        data_out: ["OUT_0", "OUT_N..."],
        config: {
            script_b64: "string (hidden/modal)",
            num_in: "number",
            num_out: "number",
        },
    },
    SerialMonitor: {
        category: "Debug",
        description: "Imprime valores de dados no terminal serial do ESP32.",
        events_in: ["REQ"],
        events_out: ["CNF"],
        data_in: ["IN_0", "IN_N..."],
        data_out: [],
        config: { num_in: "number" },
    },
    UdpPublisher: {
        category: "Redes",
        description: "Transmite valores numéricos ASCII (ou eventos) em datagramas UDP.",
        events_in: ["REQ"],
        events_out: ["CNF"],
        data_in: ["DATA_IN"],
        data_out: [],
        config: { target_ip: "string", target_port: "number" },
        defaults: { target_ip: "192.168.1.100", target_port: 5000 },
    },
    UdpSubscriber: {
        category: "Redes",
        description: "Escuta silenciosamente a rede e injeta os bytes crus recebidos na malha local.",
        events_in: [],
        events_out: ["IND"],
        data_in: [],
        data_out: ["DATA_OUT"],
        config: { port: "number" },
        defaults: { port: 5000 },
    },
    MqttPublisher: {
        category: "Redes",
        description: "Publica telemetria em um broker MQTT.",
        events_in: ["REQ"],
        events_out: ["CNF"],
        data_in: ["DATA_IN"],
        data_out: [],
        config: { broker_uri: "string", target_topic: "string" },
    },
    ModbusTcpServer: {
        category: "Redes",
        description:
            "Expõe registradores para leitura e escrita por clientes Modbus/TCP (SCADA).",
        events_in: ["REQ"],
        events_out: ["CNF"],
        data_in: ["REG_IN_0", "REG_IN_N..."],
        data_out: ["REG_OUT_0", "REG_OUT_N..."],
        config: { port: "number", regs_in: "number", regs_out: "number" },
        defaults: { port: 502, regs_in: 1, regs_out: 1 },
    },
    S7Client: {
        category: "Redes",
        description:
            "Lê tags de CLPs Siemens S7 via protocolo ISO-on-TCP (RFC 1006 / porta 102).",
        events_in: ["REQ"],
        events_out: ["CNF"],
        data_in: [],
        data_out: ["DATA_OUT"],
        config: {
            target_ip: "string",
            port: "number",
            rack: "number",
            slot: "number",
            tag: "string",
        },
        defaults: {
            target_ip: "192.168.0.10",
            port: 102,
            rack: 0,
            slot: 2,
            tag: "IW276",
        },
        configDescriptions: S7_CONFIG_DESCRIPTIONS,
    },
    S7Publisher: {
        category: "Redes",
        description:
            "Escreve valores em tags de CLPs Siemens S7 via protocolo ISO-on-TCP (RFC 1006 / porta 102).",
        events_in: ["REQ"],
        events_out: ["CNF"],
        data_in: ["DATA_IN"],
        data_out: [],
        config: {
            target_ip: "string",
            port: "number",
            rack: "number",
            slot: "number",
            tag: "string",
            verify_write: "boolean",
        },
        defaults: {
            target_ip: "192.168.0.10",
            port: 102,
            rack: 0,
            slot: 2,
            tag: "QW272",
            verify_write: true,
        },
        configDescriptions: S7_CONFIG_DESCRIPTIONS,
    },
};

/**
 * Resolve o valor inicial padrão recomendado para um parâmetro de configuração de Function Block.
 *
 * @param key - Identificador da propriedade de configuração (ex.: `period_ms`, `freq`, `script_b64`).
 * @param type - Tipo declarado no schema do bloco (`"number"`, `"string"`, `"boolean"`, etc.).
 * @param blockType - Tipo opcional do bloco para consulta de padrões específicos declarados em `BLOCK_SCHEMA`.
 * @returns Valor inicial padrão coerente com o domínio de controle industrial.
 */
export function getSmartDefault(
    key: string,
    type: string,
    blockType?: string
): string | number | boolean {
    if (blockType) {
        const blockDefault = BLOCK_SCHEMA[blockType]?.defaults?.[key];
        if (blockDefault !== undefined) {
            return blockDefault;
        }
    }

    if (key === "period_ms") return 1000;
    if (key === "freq") return 1000;
    if (key === "ppr") return 360;
    if (key === "adc_channel") return 1;
    if (key === "adc_unit") return 1;
    if (key.includes("port")) return 502;
    if (key === "target_ip") return "192.168.1.100";
    if (key === "target_topic") return "4deacis/arthur/teste";
    if (key === "broker_uri") return "mqtt://test.mosquitto.org";
    if (key === "expression") return "IN_1 + IN_2";
    if (key.startsWith("num_")) return 1;
    if (key === "script_b64") return encodeUtf8Base64(DEFAULT_LUA_SCRIPT);

    if (type === "number") return 0;
    if (type === "boolean") return false;
    return "";
}
