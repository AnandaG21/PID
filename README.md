# SEM - Sistema Escola Musical

Repositório de entrega final do **Projeto Integrador de Tecnologias (PID)**

## Descrição do Grupo

A **TechGenius** é a equipe responsável pelo levantamento de requisitos, modelagem, desenvolvimento e implantação do **Sistema Escola Musical (SEM)**. O grupo atua com foco na criação de soluções digitais educacionais que descomplicam a gestão escolar e aproximam administradores, professores, alunos e responsáveis de forma clara, organizada e prática.

**Scrum Master:** Ananda Gabriela Fogaça Herculano

## Integrantes do Grupo (Nome e RA)

| Nome Completo | RA | Papel na Equipe |
| Ananda Gabriela Fogaça Herculano | `10482615122` | Scrum Master 
| Arthur Oliveira Cancian | `10482625835` 
| Caique de Lima Santos | `10482615006` 
| Cauã Silva Macedo | `10482613941` 
| Ellen Priscila da Silva Oliveira | `10482625290` 


## Descrição do Projeto

O **Sistema Escola Musical (SEM)** é uma aplicação web desenvolvida para otimizar a gestão administrativa, pedagógica e financeira de escolas de música, acompanhada de um portal institucional público personalizável.

### Perfis de acesso implementados

- **Administrador (Secretaria):** gerencia alunos, professores, cursos e modalidades musicais, turmas, grade de horários, matrículas, vínculos de responsáveis, mensalidades (geração, baixa manual em dinheiro e emissão de recibos e comprovantes em PDF), relatórios gerenciais, personalização do site institucional.
- **Professor:** visualiza suas turmas e horários, registra diários de classe com chamada de presença e acompanha/registra o desempenho dos alunos.
- **Aluno:** consulta seus cursos, horários e mensalidades, podendo pagar online via Mercado Pago (Pix, Boleto ou Cartão) .
- **Responsável:** acompanha os cursos e mensalidades dos alunos vinculados à sua conta, podendo efetuar pagamentos.


## Itens Incluídos no Repositório (Organização)

```text
PID/
├── README.md                                        # Apresentação do grupo, projeto e organização do repositório
├── .gitignore                                       # Arquivos ignorados no versionamento
├── codigo-fonte/                                    # Código-fonte completo do Sistema Escola Musical (SEM)
│   ├── app.js                                       # Servidor Express e configuração principal
│   ├── package.json                                 # Dependências e scripts do projeto
│   ├── vercel.json                                  # Configuração de publicação na Vercel
│   ├── controllers/                                 # Regras de negócio e controle das requisições
│   ├── middleware/                                  # Autenticação, permissões, segurança e upload de imagens
│   ├── models/                                      # Acesso e consultas ao banco PostgreSQL
│   ├── routes/                                      # Rotas da aplicação
│   ├── services/                                    # Serviços de Mercado Pago, e-mail e geração de PDFs
│   ├── utils/                                       # Conexão com o banco
│   ├── scripts/schema.sql                           # Script SQL de criação do banco de dados
│   ├── views/                                       # Telas da aplicação em EJS
│   └── public/                                      # Arquivos estáticos (CSS, JS e imagens)
├── documentacao/
│   ├── ERS-Sistema-Escola-Musical.pdf               # Especificação de Requisitos de Software (versão final)
│   └── declaracao-finalizacao/                      # Declaração de Finalização das Atividades do PIT (assinada e carimbada)
├── fotos/                                           # Registros fotográficos das atividades e implantação na instituição
└── video/                                           # Vídeo de apresentação das funções básicas implementadas (ou link)
```
