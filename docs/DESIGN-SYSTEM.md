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

| Token | Claro | Escuro | Uso |
|---|---|---|---|
| `canvas` | `#000000` | `#000000` | atrás da folha |
| `bg` | `#F2F2F7` | `#131218` | fundo da folha |
| `surface` | `#FFFFFF` | `#1D1C22` | cartões e campos |
| `control` | `#E4E3EA` | `#28282B` | botão em pílula |
| `fg` | `#16161A` | `#F2F2F5` | texto |
| `muted` | `#5F5E66` | `#A6A5AB` | valor e rótulo |
| `icon` | `#75747C` | `#8F8E96` | ícones de linha |
| `border` | `#E5E4EA` | `#2A292F` | divisor |
| `accent` | `#2F71E2` | `#2F71E2` | botão primário, ligado |
| `accent-soft` | `#1D5BC4` | `#5B8DEF` | texto de ação e foco |
| `switch-off` | `#C9C8D0` | `#3A3941` | switch desligado |
| `danger` | `#C4251C` | `#FF6B61` | apagar |

## Medidas

- Margem lateral 14px. Cartão com raio 12px; folha com raio 32px no topo.
- Cabeçalho 64px: título 17px/700 no centro, pílula à direita ("Done"; "Cancel" em formulários).
- Rótulo de seção 14px/600, fora do cartão, 6px acima dele. 20px entre seções.
- Linhas: tocável 38px (`min-h-row`), leitura 36px (`min-h-9`), divisor de 1px com recuo de 14px (`.list`).
- Pílula 37px (`.pill`). Botão primário 40px. Campo 44px. Switch 56×25px.

## Regras

- Azul só para ação e estado ligado. Vermelho só para apagar.
- Ícones de linha cinza, 16px, somente em Settings.
- Valor à direita em cinza.
