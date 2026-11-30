import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  JoinColumn,
  ManyToOne,
  PrimaryGeneratedColumn,
} from 'typeorm';
import { User } from '../../users/entities/user.entity';

export type LlmCallStatus = 'success' | 'error' | 'aborted';
export type LlmCallOperation = 'generate' | 'stream';

@Entity('llm_calls')
export class LlmCall {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Index('idx_llm_calls_request_id')
  @Column({ name: 'request_id', type: 'uuid' })
  requestId: string;

  @Index('idx_llm_calls_user_id')
  @Column({ name: 'user_id', type: 'uuid', nullable: true })
  userId: string | null;

  @ManyToOne(() => User, { onDelete: 'SET NULL', nullable: true })
  @JoinColumn({ name: 'user_id' })
  user: User | null;

  @Column({ type: 'varchar', length: 32 })
  provider: string;

  @Column({ type: 'varchar', length: 100 })
  model: string;

  @Column({ type: 'varchar', length: 16 })
  operation: LlmCallOperation;

  @Column({ type: 'varchar', length: 16 })
  status: LlmCallStatus;

  @Column({ name: 'input_tokens', type: 'int', nullable: true })
  inputTokens: number | null;

  @Column({ name: 'output_tokens', type: 'int', nullable: true })
  outputTokens: number | null;

  // Total time from sending the request to finishing (or failing)
  @Column({ name: 'latency_ms', type: 'int' })
  latencyMs: number;

  // Streaming only: time until the first piece of text arrived.
  @Column({ name: 'time_to_first_token_ms', type: 'int', nullable: true })
  timeToFirstTokenMs: number | null;

  @Column({ name: 'error_message', type: 'text', nullable: true })
  errorMessage: string | null;

  @Index('idx_llm_calls_created_at')
  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt: Date;
}

