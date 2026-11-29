# 01 — Relatório de Pesquisa Técnica (Sistema de Localização do War Thunder)

> **Projeto:** War Thunder Localization Manager (WTLM)  
> **Fase:** 1 — Investigação Técnica, Evidências e Verificação de Hipóteses  
> **Status:** Pesquisa Concluída (Sem modificação de arquivos locais)

---

## 1. Funcionamento Real da Custom Localization

O motor **Dagor Engine** (Gaijin Entertainment) carrega textos de interface, veículos e armamentos por padrão a partir do arquivo empacotado `<WT_ROOT>/lang.vromfs.bin` (Virtual ROM File System). Quando o modo de localização personalizada está ativo, o cliente passa a priorizar arquivos CSV soltos no diretório `<WT_ROOT>/lang/`.

### 1.1 Ativação via `config.blk` e Interface do Jogo
Existem dois meios legítimos e documentados para ativar o recurso:
1. **Edição direta do `<WT_ROOT>/config.blk`:** Inserção da chave booleana `testLocalization:b=yes` dentro do bloco `debug{}`:
   ```blk
   debug{
     testLocalization:b=yes
   }
   ```
2. **Menu interno do jogo (versões recentes):** Em *Options → Main Parameters → Custom localization*, que grava a mesma diretiva no `config.blk`.

> [!WARNING] Limitação Crítica do `config.blk`
> Em determinadas atualizações do Gaijin Launcher ou redefinições de perfil gráfico, o launcher reescreve o `config.blk` e pode remover chaves manuais do bloco `debug{}` caso o arquivo esteja aberto ou malformado. Qualquer ferramenta externa deve fazer *parse* estrutural do formato BLK texto (preservando demais chaves de `debug{}`) e nunca sobrescrever o arquivo inteiro com templates fixos.

---

## 2. Estrutura e Comportamento da Pasta `lang`

Quando o jogo é iniciado com `testLocalization:b=yes` e a pasta `<WT_ROOT>/lang/` **não existe** (ou está completamente vazia):
1. O executável do jogo (`aces.exe`) extrai o conteúdo textual atual de `lang.vromfs.bin` para `<WT_ROOT>/lang/`.
2. São gerados dezenas de arquivos `.csv` (ex.: `units.csv`, `units_weaponry.csv`, `menu.csv`, `hud.csv`, `missions_hints.csv`, etc.) além do índice mestre `localization.blk`.

### 2.1 Comportamento Após Atualizações do Jogo (A Raiz do Problema)
- **Congelamento estático:** A partir do momento em que `<WT_ROOT>/lang/` existe no disco, **nem a Steam nem o Gaijin Launcher atualizam os arquivos `.csv` dentro de `lang/`**. Os atualizadores oficiais atualizam apenas os contêineres binários (como `lang.vromfs.bin`).
- **Efeito em novos veículos/strings:** Como o jogo lê `lang/units.csv` em vez do `lang.vromfs.bin` recém-atualizado, qualquer veículo ou armamento introduzido no novo patch não existe no CSV local. O motor Dagor exibe então a chave crua interna (ex.: `us_f_18c_late_shop` ou `hud/new_radar_mode`).
- **Exclusão parcial de arquivos CSV (Armadilha Técnica):** Se o usuário apagar *apenas* `lang/units.csv` mantendo `lang/localization.blk` e os demais CSVs, **o War Thunder NÃO regenera apenas o arquivo faltante nem faz fallback limpo por arquivo para o `lang.vromfs.bin`**. Isso resulta em ausência generalizada de textos ou erro fatal de inicialização (`Error 81110007`). Para regeneração nativa pelo jogo, toda a pasta `lang/` precisa estar ausente/vazia na inicialização.

---

## 3. Funcionamento do `localization.blk` e Ordem de Carregamento

Localizado em `<WT_ROOT>/lang/localization.blk`, este arquivo em sintaxe BLK texto define idiomas suportados (`english`, `portuguese`, `russian`, etc.) e a tabela de carregamento `locTable{}`.

### 3.1 Regra de Precedência Sequencial (Top-to-Bottom)
Dentro do bloco `locTable{}`, cada arquivo CSV é declarado sequencialmente:
```blk
locTable{
  file:t="%lang/aces.csv"
  file:t="%lang/units.csv"
  file:t="%lang/units_weaponry.csv"
  file:t="%lang/menu.csv"
  // ... demais arquivos oficiais ...
  file:t="%lang/zz_wtlm_overrides.csv"
}
```
- **Evidência confirmada:** O motor lê `locTable{}` de cima para baixo. **Caso um mesmo `<ID>` apareça em múltiplos arquivos listados, a última definição carregada vence (override).**
- **Impacto arquitetural crucial:**
  - É **plenamente possível** manter as personalizações do usuário em um arquivo separado (`%lang/zz_wtlm_overrides.csv`) referenciado na última linha de `locTable{}` sem alterar uma única linha do `units.csv` base!
  - **PORÉM (Refutação Parcial de Hipótese Comum):** Ter apenas um arquivo de override **não elimina a necessidade de atualizar os CSVs base (`units.csv`, `menu.csv`, etc.)** presentes em `lang/`. Como `testLocalization:b=yes` faz o jogo carregar toda a tabela a partir de `%lang/`, se os CSVs base dentro de `lang/` forem da versão antiga, os veículos novos continuarão sem nome até que os CSVs base em `lang/` também sejam atualizados para a nova versão.

### 3.2 Recarregamento Sem Reiniciar o Cliente
- **Descoberta operacional:** Se o jogo já estiver aberto no hangar e arquivos `.csv` em `lang/` forem editados, trocar o idioma nas opções do jogo (ex.: *Português → Inglês → Português*) força o Dagor Engine a recarregar `lang/` sem reiniciar o `aces.exe`.
- Porém, por segurança contra corrupção e bloqueio de descritores de arquivo (file locks no Windows), a sincronização automatizada deve ocorrer preferencialmente com o cliente fechado.

---

## 4. Estrutura, Codificação e Formatação dos Arquivos CSV

Apesar da extensão `.csv`, os arquivos do War Thunder utilizam uma dialética específica do Dagor Engine:

| Propriedade | Especificação Exata | Risco de Incompatibilidade |
| :--- | :--- | :--- |
| **Codificação** | **UTF-8** (preferencialmente sem BOM; UTF-16 ou ANSI quebram o parser) | Crash na inicialização ou caracteres corrompidos (`mojibake`). |
| **Delimitador** | Ponto e vírgula (`;`) | Vírgulas comuns separam errado caso editado em Excel mal configurado. |
| **Qualificador de Texto** | Aspas duplas (`"..."`) ao redor de strings | Aspas internas devem seguir o escape esperado pelo parser Dagor (`""` ou `\"` conforme contexto; biblioteca `wt_csv` trata nativamente). |
| **Cabeçalho (Linha 1)** | `"<ID\|readonly\|noverify>";"<English>";"<French>";...;"<Comments>";"<maxchars>"` | A ordem das colunas de idioma **não deve ser assumida por índice fixo**, mas mapeada pelo nome no cabeçalho (`<English>`, `<Portuguese>`, etc.). |
| **Quebras de linha** | `\r\n` ou `\n` fora de campos; sequências literais `\n` dentro de tooltips | Quebras de linha reais não escapadas quebram o alinhamento da tabela. |

---

## 5. Identificadores de Aeronaves e Marcadores de Distância (`units.csv`)

Cada veículo no `units.csv` possui **4 chaves derivadas** do seu identificador interno de asset (`<unit_id>`):

| Sufixo | Exemplo (`f_16c_block_50`) | Onde aparece no jogo | Valor Padrão Típico (Gaijin) |
| :--- | :--- | :--- | :--- |
| **`_shop`** | `f_16c_block_50_shop` | Árvore tecnológica (Tech Tree), slot da tripulação no hangar, loja | `F-16C` ou `␗F-16A MLU` (com símbolo de nação) |
| **`_0`** | `f_16c_block_50_0` | Ficha técnica (Stat Card), placar detalhado e marcador de **curta distância** | `F-16C Block 50` (designação mais completa) |
| **`_1`** | `f_16c_block_50_1` | Marcador tático no HUD / trava de radar em **média distância** | `F-16C` (designação abreviada pela Gaijin) |
| **`_2`** | `f_16c_block_50_2` | Contextos secundários de HUD / marcador reduzido / log secundário | `F-16` ou designação genérica curta |

### 5.1 Diferença entre `_2` e Marcadores Genéricos de Longa Distância
- Em batalhas aéreas Realistas (ARB), antes que a tripulação identifique o modelo do alvo (sistema de *spotting* / *Keen Vision*), o jogo exibe rótulos genéricos de classe (`Fighter` / `Strike Aircraft` / `Bomber`), cujas chaves ficam em entradas genéricas de classe (`exp_fighter`, `exp_assault`, `exp_bomber`, etc.), e **não** no `<unit_id>` específico do avião (pois o cliente não revela o modelo exato além do alcance de identificação para evitar vantagem indevida).
- Assim que o alvo entra na distância de identificação do motor de jogo, o HUD alterna entre os sufixos `_1` / `_0` do veículo. Portanto, personalizar `_0`, `_1`, `_2` e `_shop` dá controle total sobre como o veículo identificado é exibido em todas as distâncias legítimas do HUD, placar, killfeed e hangar.

### 5.2 Armadilha Oculta: Filtragem de Aeronaves no `units.csv`
- **Fato crítico:** O arquivo `units.csv` contém **todos** os veículos do jogo misturados (~15.000+ chaves: aviões, tanques, helicópteros, navios, drones e unidades de IA) e **não possui coluna de categoria (`aircraft`, `tank`, etc.)**.
- Ao contrário de tanques (que quase sempre usam prefixo de nação como `us_`, `germ_`, `ussr_`), aeronaves têm convenções históricas heterogêneas (`bf-109g-6`, `spitfire_ix`, `f-16c_block_50`, `mig_29_9_13`).
- **Solução necessária:** Para oferecer um "Editor de Nomes de Aeronaves" preciso e com filtros por Nação, Era (Rank) e Papel (Caça, Ataque, Bombardeiro), o sistema deve cruzar os `<unit_id>` com um **Catálogo de Metadados de Unidades** extraído/pré-compilado dos arquivos de definição do jogo (`wpcost.blkx` / `unittags.blkx`).

---

## 6. Métodos de Obtenção/Regeneração dos Arquivos Originais (Sem Interação Manual)

Investigamos as três únicas vias tecnicamente reais para obter a camada Vanilla atualizada após um patch:

| Método | Funcionamento | Interação do Usuário | Dependência de Rede | Velocidade |
| :--- | :--- | :--- | :--- | :--- |
| **M1. Extração Local Read-Only (`lang.vromfs.bin`)** | Lê `<WT_ROOT>/lang.vromfs.bin` (já atualizado pela Steam/Launcher) em memória/disco externo usando bibliotecas Rust Apache-2.0 (`wt_ext_cli` / `wt_vromf`). | **Zero (100% automático)** | **Zero (Offline)** | **< 300 ms** |
| **M2. Download de Repositório Datamine (`gszabi99/War-Thunder-Datamine`)** | Baixa os CSVs desempacotados de `lang.vromfs.bin_u/` via HTTPS/Git correspondentes à tag da versão instalada. | **Zero (automático quando publicado)** | **Sim (GitHub/CDN)** | **2–15 s** (mas pode atrasar minutos/horas após o patch sair) |
| **M3. Regeneração Nativa Assistida pelo Jogo** | Move backup de `lang/`, deixa `lang/` limpa, aguarda o usuário abrir o `aces.exe` uma vez (que extrai os CSVs) e aplica os overrides. | **Requer 1 abertura do jogo** | **Zero** | Depende do boot do jogo (~30–60 s) |

---

## 7. Identificação Confiável de Instalação e Versão (Steam vs Gaijin Launcher)

### 7.1 Detecção da Instalação no Windows
1. **Steam:** Leitura da chave de registro `HKLM\SOFTWARE\WOW6432Node\Valve\Steam` (ou `HKCU\Software\Valve\Steam`) → parse de `steamapps/libraryfolders.vdf` → verificação de `steamapps/appmanifest_236390.acf` (AppID oficial `236390`) → diretório `steamapps/common/War Thunder`.
2. **Gaijin Standalone Launcher:** Registro `HKCU\Software\Gaijin\WarThunder` / `HKCU\Software\Microsoft\Windows\CurrentVersion\Uninstall\WarThunder` e caminhos padrão (`%LOCALAPPDATA%\WarThunder`, `C:\Games\WarThunder`).
3. **Validação estrutural:** Confirmação da presença de `config.blk`, `lang.vromfs.bin` e `win64/aces.exe` (ou `aces.exe`).

### 7.2 Identificação Exata da Versão Instalada
- **`appmanifest_236390.acf` (Steam) NÃO é suficiente sozinho:** Usuários da Steam frequentemente abrem o Gaijin Launcher a partir da pasta Steam ou recebem mini-patches internos da Gaijin sem alterar o `buildid` da Steam imediatamente.
- **Fontes primárias confiáveis (independentes de Steam vs Standalone):**
  1. Arquivo `version` interno dentro do cabeçalho/raiz de `lang.vromfs.bin` (ex.: `2.43.0.45`) + hash **SHA-256 / BLAKE3** e `mtime` do próprio `<WT_ROOT>/lang.vromfs.bin`.
  2. Atributo de versão em `<WT_ROOT>/warthunder.yup` e `<WT_ROOT>/content/pkg_main.ver`.
- **Detecção de atualização em andamento (Update Lock):** Presença de arquivos `.yup.update`, processos `launcher.exe` gravando em disco, ou `StateFlags != "4"` no `appmanifest_236390.acf` da Steam indicam que uma atualização ainda está em curso e **nenhuma sincronização deve iniciar até a conclusão**.

---

## 8. Segurança, EULA e Anti-Cheat (BattlEye / EAC)

- **Transição para BattlEye:** O War Thunder substituiu progressivamente o Easy Anti-Cheat (EAC) pelo **BattlEye (`beac_wt_mlauncher.exe` / `BEService`)**.
- **Posição oficial sobre Custom Localization:** A Gaijin disponibiliza oficialmente o suporte a `testLocalization:b=yes` e a opção *"Custom localization"* no menu do próprio jogo, além de hospedar uma categoria dedicada a localizações no portal oficial **War Thunder Live (`live.warthunder.com`)**. Alterar textos em `<WT_ROOT>/lang/*.csv` e `<WT_ROOT>/lang/localization.blk` é **100% permitido** e opera exclusivamente sobre strings de interface do cliente.
- **Limites estritos de segurança:**
  - **NUNCA modificar** `lang.vromfs.bin`, `aces.vromfs.bin`, executáveis (`aces.exe`) ou DLLs — o BattlEye verifica a integridade dos binários e arquivos `.vromfs.bin` originais.
  - **NUNCA abrir handles** (`OpenProcess` de leitura/escrita de memória) sobre `aces.exe` ou processos do BattlEye. Para verificar se o jogo está aberto, usar apenas consulta passiva de lista de processos do sistema operacional ou tentativa não-intrusiva de lock nos próprios arquivos de `lang/` enquanto o cliente está fechado.
  - **Nota sobre EULA e Leitura de `lang.vromfs.bin`:** Embora ler `lang.vromfs.bin` em modo *read-only* fora de execução não interaja com o BattlEye nem modifique binários do jogo (sendo prática padrão de projetos Apache-2.0 como `wt_ext_cli`), o EULA genérico da Gaijin restringe engenharia reversa/descompilação de formatos proprietários. Por transparência, nossa arquitetura suportará também o modo *Remote Datamine / Regeneração Nativa* caso o usuário deseje operar sem ler `.vromfs.bin` localmente.

---

## 9. Confirmação ou Refutação das Hipóteses Iniciais

| # | Hipótese / Premissa Inicial | Veredito | Evidência Técnica |
| :--- | :--- | :--- | :--- |
| **H1** | Arquivos na pasta `lang/` ficam congelados após updates da Steam/Launcher, gerando nomes quebrados. | **CONFIRMADA** | `testLocalization:b=yes` instrui o motor a ler CSVs soltos em `lang/`, que os atualizadores oficiais ignoram. |
| **H2** | É possível usar um arquivo `.csv` de override separado respeitando a ordem de carregamento do `localization.blk`. | **CONFIRMADA (com ressalva vital)** | `locTable{}` carrega de cima para baixo (último vence). **Ressalva:** os CSVs base em `lang/` ainda precisam ser atualizados a cada patch, pois o jogo não faz fallback automático para `lang.vromfs.bin` para chaves novas se `units.csv` antigo estiver em `lang/`. |
| **H3** | Apagar apenas `units.csv` força o jogo a regenerar somente ele no próximo boot. | **REFUTADA** | Apagar um único CSV mantendo `lang/` causa strings ausentes ou crash `81110007`. O jogo só regenera nativamente quando `lang/` está vazia/ausente. |
| **H4** | `units.csv` contém metadados suficientes para listar apenas aeronaves. | **REFUTADA** | `units.csv` possui apenas `ID` + colunas de idiomas, misturando tanques, navios, armas e aviões. Exige um índice auxiliar de metadados de unidades. |
| **H5** | É possível obter os arquivos originais atualizados sem abrir o jogo manualmente. | **CONFIRMADA** | Viável via extração local *read-only* de `lang.vromfs.bin` (< 300ms, offline) ou download automático de `War-Thunder-Datamine`. |
| **H6** | Marcadores de longa distância antes da identificação ("Caça"/"Bombardeiro") são controlados por `<unit_id>_2` de cada avião. | **PARCIALMENTE REFUTADA** | Antes do *spotting* identificar o modelo, o jogo usa chaves globais de classe (`exp_fighter`, `exp_bomber`). Após identificado, alterna entre `<id>_1` / `<id>_0` / `<id>_2`. |

---

## 10. Questões Técnicas Ainda em Aberto (Para Validar na PoC)

1. **Comportamento de Overrides Parciais de Coluna:** Se `zz_wtlm_overrides.csv` contiver apenas as colunas `"<ID|readonly|noverify>";"<Portuguese>";"<English>"` (omitindo os outros 18 idiomas de `units.csv`), o Dagor Engine aceita normalmente ou exige cabeçalho idêntico ao `units.csv`? *(Fácil de validar na PoC; por segurança, gerar todas as colunas do cabeçalho base é trivial e elimina o risco).*
2. **Variações futuras do formato `vromfs.bin`:** A Gaijin ocasionalmente atualiza parâmetros de compressão Zstd nos contêineres VROMFS. Precisamos validar `wt_vromf` / `wt_ext_cli` contra a build atual instalada na Fase 8 (PoC).
3. **Preservação de `testLocalization:b=yes` em updates maiores da Steam:** Verificar em quais cenários exatos o Gaijin Launcher reescreve o bloco `debug{}` do `config.blk`.

---

## 11. Fontes Consultadas

1. **War Thunder Official Wiki — Custom Localizations:** Documentação oficial sobre `config.blk`, `testLocalization:b=yes`, estrutura CSV (`;`, UTF-8, `<ID|readonly|noverify>`) e `localization.blk` (`wiki.warthunder.com`).
2. **Warthunder Open Source Foundation (`wt_ext_cli`, `wt_csv`, `wt_blk`):** Especificação técnica e implementação em Rust (Apache-2.0) do desempacotador `vromfs.bin` e parser dialético de CSVs do Dagor Engine (`github.com/Warthunder-Open-Source-Foundation`).
3. **War Thunder Datamine (`gszabi99/War-Thunder-Datamine`):** Estrutura espelhada de `lang.vromfs.bin_u/`, `units.csv`, `localization.blk` e metadados `wpcost.blkx` (`github.com/gszabi99/War-Thunder-Datamine`).
4. **Fóruns Oficiais da Gaijin & Comunidade Técnica (`forum.warthunder.com`, `live.warthunder.com`):** Comportamento de precedência do `locTable{}`, sufixos `_shop`, `_0`, `_1`, `_2`, recarregamento via troca de idioma e política oficial de permissão de mods de texto perante EAC/BattlEye.
5. **Repositórios analisados na Fase 2:** `Vonarian/gramercy`, `FrogFlavouredWater/NeoWT-Language_Editor`, `jaek898/wt-localization`, `Challanger524/WT_DeRename`, `B4T3S/Warthunder-Translation-Editor`.
