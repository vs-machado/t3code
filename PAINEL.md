# Painel móvel do T3 Code

Na visualização ampla, use os ícones ao lado das abas para mover o painel inteiro ou abri-lo em outra janela. Para voltar, feche a janela ou clique em Reattach panel. O lado fica salvo localmente. A janela acompanha o painel da conversa e fecha quando ele é desmontado.

## Atualizar a partir da versão oficial

Com a árvore de trabalho limpa, na pasta do clone original, rode no PowerShell:

```powershell
git switch feature/left-panel
git fetch upstream main
git rebase upstream/main
git push --force-with-lease origin feature/left-panel
```

Pare se algum comando falhar. Em caso de conflito, resolva os arquivos, use `git add` nos arquivos resolvidos e `git rebase --continue`, ou cancele com `git rebase --abort`. O push atualiza apenas a branch personalizada. Em outro clone, configure upstream com `git remote add upstream https://github.com/pingdotgg/t3code.git`.

Para gerar um patch atualizado após o rebase, mantendo a alteração em um único commit, use `git format-patch -1 --output-directory ..`. Em uma branch limpa da nova versão, use `git am -3 caminho-do-arquivo.patch`. Essa é uma alternativa ao rebase.

## Verificação manual

1. Abra Files e Changes. Alterne o lado e confira a seleção e a ordem das abas.
2. Arraste a divisória nos dois lados e recarregue para confirmar o lado salvo.
3. Destaque, troque de aba e feche a janela. Repita usando o botão de reencaixe.
4. Confira os modos maximizado e compacto e a barra de título com a sidebar recolhida.
5. Em Files, abra um arquivo e confira a ?rvore ? esquerda do texto. Teste a divis?ria com o mouse e as setas. Em Changes, a ?rvore continua ? direita.
