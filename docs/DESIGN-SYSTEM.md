# Clock-in Design System

Baseado no "Settings Design System" (tela do app Antigravity), com os ajustes aprovados pelo Igor em 2026-12-22.
Os valores valem no código: `src/styles/theme.css`, `src/index.css` e `src/components/ui.tsx`.

## O que mudou em relação ao original

| Item | Original | Clock-in |
|---|---|---|
| Modos | só escuro | claro e escuro, segue o iPhone |
| Letra do item | 14px | 16px |
| Linha tocável | 40px | 38px |
| Linha só de leitura | 40px | 36px |
| Fonte | Inter (web), SF Pro (iOS) | fonte do sistema (SF Pro no iPhone) |
| Botão primário | 32px | 40px |
| Telas | só Settings | todas |

## Cores

Somente preto e branco (pedido do Igor em 2026-12-22). A única cor é o vermelho de apagar.

| Token | Claro | Escuro | Uso |
|---|---|---|---|
| `canvas` | `#000000` | `#000000` | atrás da folha |
| `bg` | `#FFFFFF` | `#000000` | fundo da folha |
| `surface` | `#F4F4F5` | `#18181B` | cartões e campos |
| `control` | `#E4E4E7` | `#27272A` | botão em pílula |
| `fg`, `accent-soft` | `#09090B` | `#FAFAFA` | texto, texto de ação e foco |
| `muted`, `icon` | `#5F5F68` | `#A1A1AA` | valor, rótulo, ícones de linha |
| `border` | `#E4E4E7` | `#2F2F35` | divisor |
| `accent` | `#09090B` | `#FAFAFA` | botão primário, ligado |
| `accent-fg` | `#FFFFFF` | `#09090B` | sobre o `accent` |
| `switch-off` | `#D4D4D8` | `#3F3F46` | switch desligado |
| `danger` | `#C4251C` | `#FF6B61` | apagar |

## Medidas

- Margem lateral 14px. Cartão com raio 12px; folha com raio 32px no topo.
- Cabeçalho 64px: título 17px/700 no centro, pílula à direita ("Done"; "Cancel" em formulários).
- Rótulo de seção 14px/600, fora do cartão, 6px acima dele. 20px entre seções.
- Linhas: tocável 38px (`min-h-row`), leitura 36px (`min-h-9`), divisor de 1px com recuo de 14px (`.list`).
- Pílula 37px (`.pill`). Botão primário 40px. Campo 44px. Switch 56×25px.

## Regras

- Sem cor: ação e estado ligado em preto (claro) ou branco (escuro). Vermelho só para apagar.
- Ícones de linha cinza, 16px, somente em Settings.
- Ícones dos mapas em preto e branco invertidos, com contorno no modo claro.
- Valor à direita em cinza.
