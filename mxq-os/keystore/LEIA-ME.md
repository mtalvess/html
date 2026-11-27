# Chave de assinatura de TESTE

`mxq-debug.keystore` assina os APKs de teste do MXQ OS (senha `android`, alias `androiddebugkey`,
o padrão das chaves de depuração do Android).

- Ela é **pública de propósito**: permite que cada nova versão montada pelo GitHub Actions instale
  **por cima** da anterior, sem desinstalar.
- Por ser pública, **não é uma chave de produção**. Qualquer pessoa com acesso a este repositório
  poderia assinar um APK com ela. Para uso pessoal na própria TV Box isso é aceitável; uma versão
  "final" deve usar uma chave privada guardada fora do repositório (segredo do GitHub).
