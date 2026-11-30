import { MigrationInterface, QueryRunner } from 'typeorm';

export class CreateLlmCalls1795910400002 implements MigrationInterface {
  name = 'CreateLlmCalls1795910400002';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE "llm_calls" (
        "id" uuid NOT NULL DEFAULT gen_random_uuid(),
        "request_id" uuid NOT NULL,
        "user_id" uuid,
        "provider" character varying(32) NOT NULL,
        "model" character varying(100) NOT NULL,
        "operation" character varying(16) NOT NULL,
        "status" character varying(16) NOT NULL,
        "input_tokens" integer,
        "output_tokens" integer,
        "latency_ms" integer NOT NULL,
        "time_to_first_token_ms" integer,
        "error_message" text,
        "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        CONSTRAINT "pk_llm_calls" PRIMARY KEY ("id"),
        CONSTRAINT "fk_llm_calls_user" FOREIGN KEY ("user_id")
          REFERENCES "users"("id") ON DELETE SET NULL
      )
    `);
    await queryRunner.query(`CREATE INDEX "idx_llm_calls_request_id" ON "llm_calls" ("request_id")`);
    await queryRunner.query(`CREATE INDEX "idx_llm_calls_user_id" ON "llm_calls" ("user_id")`);
    await queryRunner.query(`CREATE INDEX "idx_llm_calls_created_at" ON "llm_calls" ("created_at")`);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP INDEX "idx_llm_calls_created_at"`);
    await queryRunner.query(`DROP INDEX "idx_llm_calls_user_id"`);
    await queryRunner.query(`DROP INDEX "idx_llm_calls_request_id"`);
    await queryRunner.query(`DROP TABLE "llm_calls"`);
  }
}
