# Controle de Semáforos 8086 — Simulador 2D em TypeScript

Simulador interativo de controle de tráfego em **60 FPS** construído com **TypeScript**, **Vite** e **HTML5 Canvas 2D**, recriando e expandindo o projeto acadêmico [Project #6 - Traffic Light Control](https://github.com/yousefkotp/8086-Assembly-Projects/tree/main/Project%20%236%20-%20Traffic%20Light%20Control) originalmente escrito em **Assembly 8086** para o emulador `emu8086`.

O núcleo do simulador preserva o protocolo exato de **12 bits do registrador `AX` enviado à porta de I/O `4`**, enquanto entrega um cenário urbano completo em tempo real com veículos, pedestres, botão de travessia e modo Dia/Noite.

> **Demo Online (GitHub Pages):** [https://m4ntonio.github.io/traffic-light-control-8086/](https://m4ntonio.github.io/traffic-light-control-8086/)

---

## Funcionalidades Principais

- **Cenário Urbano 2D em 60 FPS (Canvas HiDPI `800×800`)**:
  - Cruzamento de 4 vias (`N`, `E`, `S`, `W`) em mão direita com asfalto, faixas de rolamento, setas direcionais, linhas duplas amarelas e faixas de retenção.
  - 4 faixas de pedestres, calçadas com juntas de dilatação e 4 parques arborizados nas esquinas.
  - 4 conjuntos semafóricos posicionados com LEDs individuais (Vermelho, Amarelo, Verde) e brilho radial realista.
  - 7 tipos de veículos (`sedan`, `hatchback`, `suv`, `taxi`, `van`, `truck`, `bus`) com aceleração, frenagem suave, distância segura entre veículos (sem sobreposição), luzes de freio e conversões aleatórias à direita (`S → E`, `N → W`, `W → S`, `E → N`) em arco suave com seta piscando e mesclagem segura na via de saída.
  - Pedestres animados que caminham continuamente pelas calçadas de uma ponta à outra, aguardam em fila no meio-fio quando o sinal está fechado, atravessam na faixa ao liberar e seguem pela calçada oposta até sair da tela.

- **Modo Dia e Modo Noite**:
  - **Dia**: paleta diurna com parques iluminados, sombras suaves e marcações viárias nítidas.
  - **Noite**: asfalto noturno, pools de luz quente nos postes das esquinas, cones de faróis projetados à frente dos carros, lanternas traseiras acesas e bloom reforçado nos LEDs dos semáforos.

- **Travessia Automática e Botão de Pedestre Interativo**:
  - **Travessia automática por presença (Modo Trânsito Real)**: ao encerrar o ciclo dos dois sentidos (`N/S` e `L/O`), se houver ao menos um pedestre aguardando na calçada, todas as 4 vias fecham automaticamente (`0x0249`) pelos **10s** completos + **2s** de liberação (com interruptor `ON/OFF` no painel para alternar para modo 100% manual).
  - **Antecipação pelo botão**: pode ser acionado pelo botão no painel lateral, pela tecla **`P`** ou **clicando diretamente nos botões amarelos das 4 esquinas** no Canvas. Reduz com segurança o verde atual e evita abertura duplicada no mesmo ciclo.
  - Os primeiros `7s` de travessia ficam em `WALK` (verde fixo) e os `3s` finais em `FLASHING` (verde piscante), seguidos por `2s` de **`PEDESTRIAN_CLEAR`** (tudo vermelho) antes de retomar o próximo eixo viário sem pular a vez de nenhum sentido.

- **4 Modos de Operação**:
  - **Trânsito Real**: ciclo seguro com `18s` verde → `3.5s` amarelo → `1.5s` *all-red* de segurança entre os eixos Norte/Sul e Leste/Oeste.
  - **8086 Fiel (`emu8086`)**: reproduz exatamente a máquina de estados e os tempos do código `.asm` original (`5s` *all-red* inicial → `120s` T1 → `60s` T2 → `120s` T3 → `60s` T4 → `5s` *all-red*).
  - **Amarelo Intermitente**: alterna `0x0492` e `0x0000` a cada `0.7s`, usando um árbitro de cautela alternada entre os eixos `NS`, `EW` e os **pedestres** (os carros cedem automaticamente a vez para travessias na faixa, sem colisões e sem *deadlock*).
  - **Emergência (`All-Red`)**: trava todas as 4 vias no vermelho (`0x0249`).

- **Inspetor do Registrador `AX` (Porta `4`) e Controles**:
  - Visualização ao vivo do valor em **Hexadecimal** (`0x030C`), **Binário** (`0000_0011_0000_1100`) e grade interativa dos **16 bits (`F..0`)** agrupados por via e coloridos conforme o LED aceso.
  - Multiplicador de velocidade (`1x`, `5x`, `10x`, `30x`, `60x`) com sub-passos físicos (`<= 0.05s`) para manter a física estável mesmo a `60x`.
  - Controle de fluxo de carros (`Baixo`, `Médio`, `Alto`), Pausa/Continuar, Pular Fase, Reiniciar e telemetria ao vivo (*Carros Passaram*, *Na Fila*, *Pedestres*, *Ciclos*).

---

## Protocolo 8086 (Porta `4` / Registrador `AX`)

No projeto original em Assembly 8086, cada um dos 4 semáforos ocupa **3 bits consecutivos** dentro dos 12 bits menos significativos de `AX` (os bits `C`, `D`, `E` e `F` não são utilizados):

| Semáforo / Via | Bit Vermelho (R) | Bit Amarelo (Y) | Bit Verde (G) | Bits em `AX` |
| :--- | :---: | :---: | :---: | :---: |
| **N** (Norte) | `0` | `1` | `2` | `2..0` |
| **E** (Leste) | `3` | `4` | `5` | `5..3` |
| **S** (Sul) | `6` | `7` | `8` | `8..6` |
| **W** (Oeste) | `9` | `A` (`10`) | `B` (`11`) | `11..9` |
| *Não utilizados* | — | — | — | `15..12` (`F..C`) |

### Máscaras Implementadas

| Constante | Hex | Binário (`FEDC_BA98_7654_3210`) | Significado |
| :--- | :---: | :---: | :--- |
| `MASK_ALL_RED` | `0x0249` | `0000_0010_0100_1001` | Todos os 4 semáforos em Vermelho |
| `MASK_TRANSITION_1` | `0x030C` | `0000_0011_0000_1100` | N/S Verde, L/O Vermelho |
| `MASK_TRANSITION_2` | `0x079E` | `0000_0111_1001_1110` | N/S Verde+Amarelo, L/O Vermelho+Amarelo (8086) |
| `MASK_TRANSITION_3` | `0x0861` | `0000_1000_0110_0001` | L/O Verde, N/S Vermelho |
| `MASK_TRANSITION_4` | `0x0CF3` | `0000_1100_1111_0011` | L/O Verde+Amarelo, N/S Vermelho+Amarelo (8086) |
| `MASK_NS_YELLOW` | `0x028A` | `0000_0010_1000_1010` | N/S Amarelo, L/O Vermelho (Modo Real) |
| `MASK_EW_YELLOW` | `0x0451` | `0000_0100_0101_0001` | L/O Amarelo, N/S Vermelho (Modo Real) |
| `MASK_ALL_YELLOW` | `0x0492` | `0000_0100_1001_0010` | Todos os 4 em Amarelo (Intermitente ON) |
| `MASK_ALL_OFF` | `0x0000` | `0000_0000_0000_0000` | Todos os LEDs apagados (Intermitente OFF) |

---

## Arquitetura do Projeto

O código é separado em camadas desacopladas (`core` puro sem dependências de DOM, `simulation` com física 1D/2D, `render` no Canvas e `ui` no navegador):

```text
├── index.html                                    # Estrutura da interface e painéis
├── package.json                                  # Scripts e dependências (Vite, TypeScript, Vitest)
├── tsconfig.json                                 # Configuração estrita de TypeScript
├── vite.config.ts                                # Configuração do servidor Vite
└── src/
    ├── main.ts                                   # Loop 60 FPS, sub-stepping, atalhos e binding da UI
    ├── styles.css                                # Estilização responsiva e inspetor de bits
    ├── core/
    │   ├── protocol8086.ts                       # Codificação/decodificação de 12 bits do registrador AX
    │   ├── trafficController.ts                  # Máquina de estados finitos (FSM) e fluxo de pedestres
    │   └── __tests__/
    │       └── trafficController.test.ts         # Testes unitários do protocolo 8086 e da FSM
    ├── simulation/
    │   ├── geometry.ts                           # Geometria 800x800, faixas, stop lines e botões
    │   ├── trafficWorld.ts                       # Física de veículos, pedestres e árbitro de cautela
    │   └── __tests__/
    │       └── trafficWorld.test.ts              # Teste de fluxo seguro no modo amarelo intermitente
    └── render/
        └── canvasRenderer.ts                     # Renderizador Canvas 2D (Dia/Noite, faróis e LEDs)
```

---

## Atalhos de Teclado

| Tecla | Ação |
| :---: | :--- |
| `Espaço` | Pausar / Continuar simulação |
| `P` | Acionar botão de pedestre |
| `D` | Alternar Modo Dia / Modo Noite |
| `N` | Pular para a próxima fase do semáforo |
| `R` | Reiniciar simulação |

---

## Como Executar Localmente

### Pré-requisitos
- **Node.js** (v18 ou superior recomendado) e **npm**.

### Passos

```bash
# 1. Instale as dependências
npm install

# 2. Inicie o servidor de desenvolvimento
npm run dev
```

Abra no navegador o endereço local exibido no terminal (por padrão `http://localhost:5173`).

### Outros Comandos

```bash
# Executar a suíte de testes unitários e de simulação
npm test

# Verificar tipagem TypeScript e gerar o build de produção em dist/
npm run build

# Visualizar localmente o build de produção
npm run preview
```

---

## Testes Automatizados

A suíte com **Vitest** possui **15 testes** distribuídos em 2 arquivos:

- **`src/core/__tests__/trafficController.test.ts`** (9 testes):
  - *Round-trip* de `decodeRegisterAX` e `encodeSignals` para todas as 5 máscaras originais do 8086 (`0x0249`, `0x030C`, `0x079E`, `0x0861`, `0x0CF3`).
  - Formatação hexadecimal, binária e mapeamento dos 16 bits.
  - Sequência temporal exata do modo `8086` (`5s → 120s → 60s → 120s → 60s → 5s`).
  - Invariante de segurança do modo `realistic` ao longo de múltiplos ciclos completos (Norte/Sul e Leste/Oeste nunca verdes simultaneamente).
  - Fluxo completo do botão de pedestre (encurtamento seguro do verde, `WALK` → `FLASHING` → `DONT_WALK` em `0x0249` e retomada no próximo eixo).
  - Travessia automática após `NS + EW` com `10s` fixos fechados para carros, skip quando não há pedestre ou toggle `OFF`, proteção contra duplicidade no mesmo ciclo e preservação do modo `8086`.
  - Comportamento dos modos `night_blink` e `emergency`.
- **`src/simulation/__tests__/trafficWorld.test.ts`** (6 testes):
  - Simulação de `60s` no modo `night_blink` garantindo zero colisões perpendiculares, zero conflitos entre veículos e pedestres, zero *deadlock* e alternância justa entre `NS`, `EW` e pedestres.
  - Fluxo contínuo de pedestres pelas calçadas: caminhada até a esquina, espera em fila enquanto `DONT_WALK`, travessia ao liberar `WALK` e saída pela calçada oposta.
  - Presença de veículos pesados (`truck` e `bus`) com garantia de espaçamento seguro sem sobreposição em todas as vias.
  - Integração completa da travessia automática de pedestres no modo `realistic` sem acionamento manual do botão.
  - Continuidade geométrica dos arcos de conversão à direita (`N → E`, `E → S`, `S → W`, `W → N`) e execução completa da curva com seta piscando e mesclagem sem sobreposição na via de saída.

---

## Referência / Inspiração

Baseado no exercício **Project #6 - Traffic Light Control** (curso de Microprocessadores, Alexandria University), originalmente implementado em Assembly 8086 por **Mohammed El Battawty** no repositório [yousefkotp/8086-Assembly-Projects](https://github.com/yousefkotp/8086-Assembly-Projects/tree/main/Project%20%236%20-%20Traffic%20Light%20Control).
