export type Json =
  | string
  | number
  | boolean
  | null
  | { [key: string]: Json | undefined }
  | Json[]

export type Database = {
  // Allows to automatically instantiate createClient with right options
  // instead of createClient<Database, { PostgrestVersion: 'XX' }>(URL, KEY)
  __InternalSupabase: {
    PostgrestVersion: "14.5"
  }
  public: {
    Tables: {
      ai_agent_escalation_rules: {
        Row: {
          agent_id: string
          config: Json
          created_at: string
          enabled: boolean
          id: string
          organization_id: string
          reason: Database["public"]["Enums"]["escalation_reason"]
          updated_at: string
        }
        Insert: {
          agent_id: string
          config?: Json
          created_at?: string
          enabled?: boolean
          id?: string
          organization_id: string
          reason: Database["public"]["Enums"]["escalation_reason"]
          updated_at?: string
        }
        Update: {
          agent_id?: string
          config?: Json
          created_at?: string
          enabled?: boolean
          id?: string
          organization_id?: string
          reason?: Database["public"]["Enums"]["escalation_reason"]
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "ai_agent_escalation_rules_agent_id_fkey"
            columns: ["agent_id"]
            isOneToOne: false
            referencedRelation: "ai_agents"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "ai_agent_escalation_rules_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
        ]
      }
      ai_agent_knowledge_sources: {
        Row: {
          agent_id: string
          created_at: string
          id: string
          knowledge_source_id: string
          organization_id: string
        }
        Insert: {
          agent_id: string
          created_at?: string
          id?: string
          knowledge_source_id: string
          organization_id: string
        }
        Update: {
          agent_id?: string
          created_at?: string
          id?: string
          knowledge_source_id?: string
          organization_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "ai_agent_knowledge_sources_agent_id_fkey"
            columns: ["agent_id"]
            isOneToOne: false
            referencedRelation: "ai_agents"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "ai_agent_knowledge_sources_knowledge_source_id_fkey"
            columns: ["knowledge_source_id"]
            isOneToOne: false
            referencedRelation: "knowledge_sources"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "ai_agent_knowledge_sources_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
        ]
      }
      ai_agents: {
        Row: {
          activated_at: string | null
          auto_send_enabled: boolean | null
          confidence_threshold: number | null
          conversation_mode:
            | Database["public"]["Enums"]["conversation_mode"]
            | null
          created_at: string
          custom_instructions: string | null
          description: string | null
          id: string
          instructions: string | null
          language: string | null
          max_messages_before_escalation: number | null
          model: string | null
          name: string
          organization_id: string
          primary_language: string | null
          role: string | null
          status: Database["public"]["Enums"]["ai_agent_status"]
          supported_languages: string[] | null
          tone: string | null
          updated_at: string
        }
        Insert: {
          activated_at?: string | null
          auto_send_enabled?: boolean | null
          confidence_threshold?: number | null
          conversation_mode?:
            | Database["public"]["Enums"]["conversation_mode"]
            | null
          created_at?: string
          custom_instructions?: string | null
          description?: string | null
          id?: string
          instructions?: string | null
          language?: string | null
          max_messages_before_escalation?: number | null
          model?: string | null
          name: string
          organization_id: string
          primary_language?: string | null
          role?: string | null
          status?: Database["public"]["Enums"]["ai_agent_status"]
          supported_languages?: string[] | null
          tone?: string | null
          updated_at?: string
        }
        Update: {
          activated_at?: string | null
          auto_send_enabled?: boolean | null
          confidence_threshold?: number | null
          conversation_mode?:
            | Database["public"]["Enums"]["conversation_mode"]
            | null
          created_at?: string
          custom_instructions?: string | null
          description?: string | null
          id?: string
          instructions?: string | null
          language?: string | null
          max_messages_before_escalation?: number | null
          model?: string | null
          name?: string
          organization_id?: string
          primary_language?: string | null
          role?: string | null
          status?: Database["public"]["Enums"]["ai_agent_status"]
          supported_languages?: string[] | null
          tone?: string | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "ai_agents_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
        ]
      }
      ai_escalations: {
        Row: {
          agent_id: string | null
          conversation_id: string
          created_at: string
          detail: string | null
          id: string
          organization_id: string
          reason: Database["public"]["Enums"]["escalation_reason"]
          resolved_at: string | null
          resolved_by: string | null
        }
        Insert: {
          agent_id?: string | null
          conversation_id: string
          created_at?: string
          detail?: string | null
          id?: string
          organization_id: string
          reason: Database["public"]["Enums"]["escalation_reason"]
          resolved_at?: string | null
          resolved_by?: string | null
        }
        Update: {
          agent_id?: string | null
          conversation_id?: string
          created_at?: string
          detail?: string | null
          id?: string
          organization_id?: string
          reason?: Database["public"]["Enums"]["escalation_reason"]
          resolved_at?: string | null
          resolved_by?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "ai_escalations_agent_id_fkey"
            columns: ["agent_id"]
            isOneToOne: false
            referencedRelation: "ai_agents"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "ai_escalations_conversation_id_fkey"
            columns: ["conversation_id"]
            isOneToOne: false
            referencedRelation: "conversations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "ai_escalations_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
        ]
      }
      ai_feedback: {
        Row: {
          actor_user_id: string | null
          conversation_id: string | null
          created_at: string
          id: string
          interaction_id: string | null
          note: string | null
          organization_id: string
          outcome: Database["public"]["Enums"]["ai_feedback_outcome"]
        }
        Insert: {
          actor_user_id?: string | null
          conversation_id?: string | null
          created_at?: string
          id?: string
          interaction_id?: string | null
          note?: string | null
          organization_id: string
          outcome: Database["public"]["Enums"]["ai_feedback_outcome"]
        }
        Update: {
          actor_user_id?: string | null
          conversation_id?: string | null
          created_at?: string
          id?: string
          interaction_id?: string | null
          note?: string | null
          organization_id?: string
          outcome?: Database["public"]["Enums"]["ai_feedback_outcome"]
        }
        Relationships: [
          {
            foreignKeyName: "ai_feedback_conversation_id_fkey"
            columns: ["conversation_id"]
            isOneToOne: false
            referencedRelation: "conversations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "ai_feedback_interaction_id_fkey"
            columns: ["interaction_id"]
            isOneToOne: false
            referencedRelation: "ai_interactions"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "ai_feedback_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
        ]
      }
      ai_interactions: {
        Row: {
          actor_user_id: string | null
          agent_id: string | null
          confidence: number | null
          conversation_id: string | null
          created_at: string
          error: string | null
          escalation_reason:
            | Database["public"]["Enums"]["escalation_reason"]
            | null
          escalation_triggered: boolean | null
          estimated_cost: number | null
          id: string
          input_summary: string | null
          input_tokens: number | null
          is_playground: boolean | null
          kind: Database["public"]["Enums"]["ai_interaction_kind"]
          knowledge_article_ids: string[] | null
          knowledge_source_ids: string[] | null
          latency_ms: number | null
          message_id: string | null
          model: string | null
          organization_id: string
          output: string | null
          output_tokens: number | null
          suggested_actions: Json | null
        }
        Insert: {
          actor_user_id?: string | null
          agent_id?: string | null
          confidence?: number | null
          conversation_id?: string | null
          created_at?: string
          error?: string | null
          escalation_reason?:
            | Database["public"]["Enums"]["escalation_reason"]
            | null
          escalation_triggered?: boolean | null
          estimated_cost?: number | null
          id?: string
          input_summary?: string | null
          input_tokens?: number | null
          is_playground?: boolean | null
          kind: Database["public"]["Enums"]["ai_interaction_kind"]
          knowledge_article_ids?: string[] | null
          knowledge_source_ids?: string[] | null
          latency_ms?: number | null
          message_id?: string | null
          model?: string | null
          organization_id: string
          output?: string | null
          output_tokens?: number | null
          suggested_actions?: Json | null
        }
        Update: {
          actor_user_id?: string | null
          agent_id?: string | null
          confidence?: number | null
          conversation_id?: string | null
          created_at?: string
          error?: string | null
          escalation_reason?:
            | Database["public"]["Enums"]["escalation_reason"]
            | null
          escalation_triggered?: boolean | null
          estimated_cost?: number | null
          id?: string
          input_summary?: string | null
          input_tokens?: number | null
          is_playground?: boolean | null
          kind?: Database["public"]["Enums"]["ai_interaction_kind"]
          knowledge_article_ids?: string[] | null
          knowledge_source_ids?: string[] | null
          latency_ms?: number | null
          message_id?: string | null
          model?: string | null
          organization_id?: string
          output?: string | null
          output_tokens?: number | null
          suggested_actions?: Json | null
        }
        Relationships: [
          {
            foreignKeyName: "ai_interactions_agent_id_fkey"
            columns: ["agent_id"]
            isOneToOne: false
            referencedRelation: "ai_agents"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "ai_interactions_conversation_id_fkey"
            columns: ["conversation_id"]
            isOneToOne: false
            referencedRelation: "conversations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "ai_interactions_message_id_fkey"
            columns: ["message_id"]
            isOneToOne: false
            referencedRelation: "messages"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "ai_interactions_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
        ]
      }
      ai_quality_reviews: {
        Row: {
          agent_id: string | null
          conversation_id: string
          created_at: string
          id: string
          interaction_id: string | null
          organization_id: string
          reviewed_at: string | null
          reviewer_id: string | null
          reviewer_notes: string | null
          trigger: string
          verdict: Database["public"]["Enums"]["quality_verdict"] | null
        }
        Insert: {
          agent_id?: string | null
          conversation_id: string
          created_at?: string
          id?: string
          interaction_id?: string | null
          organization_id: string
          reviewed_at?: string | null
          reviewer_id?: string | null
          reviewer_notes?: string | null
          trigger: string
          verdict?: Database["public"]["Enums"]["quality_verdict"] | null
        }
        Update: {
          agent_id?: string | null
          conversation_id?: string
          created_at?: string
          id?: string
          interaction_id?: string | null
          organization_id?: string
          reviewed_at?: string | null
          reviewer_id?: string | null
          reviewer_notes?: string | null
          trigger?: string
          verdict?: Database["public"]["Enums"]["quality_verdict"] | null
        }
        Relationships: [
          {
            foreignKeyName: "ai_quality_reviews_agent_id_fkey"
            columns: ["agent_id"]
            isOneToOne: false
            referencedRelation: "ai_agents"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "ai_quality_reviews_conversation_id_fkey"
            columns: ["conversation_id"]
            isOneToOne: false
            referencedRelation: "conversations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "ai_quality_reviews_interaction_id_fkey"
            columns: ["interaction_id"]
            isOneToOne: false
            referencedRelation: "ai_interactions"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "ai_quality_reviews_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
        ]
      }
      ai_response_locks: {
        Row: {
          ai_interaction_id: string | null
          completed_at: string | null
          conversation_id: string
          created_at: string
          organization_id: string
          source_message_id: string
          status: string
        }
        Insert: {
          ai_interaction_id?: string | null
          completed_at?: string | null
          conversation_id: string
          created_at?: string
          organization_id: string
          source_message_id: string
          status?: string
        }
        Update: {
          ai_interaction_id?: string | null
          completed_at?: string | null
          conversation_id?: string
          created_at?: string
          organization_id?: string
          source_message_id?: string
          status?: string
        }
        Relationships: [
          {
            foreignKeyName: "ai_response_locks_ai_interaction_id_fkey"
            columns: ["ai_interaction_id"]
            isOneToOne: false
            referencedRelation: "ai_interactions"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "ai_response_locks_conversation_id_fkey"
            columns: ["conversation_id"]
            isOneToOne: false
            referencedRelation: "conversations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "ai_response_locks_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "ai_response_locks_source_message_id_fkey"
            columns: ["source_message_id"]
            isOneToOne: true
            referencedRelation: "messages"
            referencedColumns: ["id"]
          },
        ]
      }
      ai_usage_records: {
        Row: {
          agent_id: string | null
          conversation_id: string | null
          created_at: string
          estimated_cost: number | null
          id: string
          input_tokens: number | null
          interaction_id: string | null
          interaction_type: Database["public"]["Enums"]["ai_interaction_kind"]
          latency_ms: number | null
          model: string | null
          organization_id: string
          output_tokens: number | null
          total_tokens: number | null
        }
        Insert: {
          agent_id?: string | null
          conversation_id?: string | null
          created_at?: string
          estimated_cost?: number | null
          id?: string
          input_tokens?: number | null
          interaction_id?: string | null
          interaction_type: Database["public"]["Enums"]["ai_interaction_kind"]
          latency_ms?: number | null
          model?: string | null
          organization_id: string
          output_tokens?: number | null
          total_tokens?: number | null
        }
        Update: {
          agent_id?: string | null
          conversation_id?: string | null
          created_at?: string
          estimated_cost?: number | null
          id?: string
          input_tokens?: number | null
          interaction_id?: string | null
          interaction_type?: Database["public"]["Enums"]["ai_interaction_kind"]
          latency_ms?: number | null
          model?: string | null
          organization_id?: string
          output_tokens?: number | null
          total_tokens?: number | null
        }
        Relationships: [
          {
            foreignKeyName: "ai_usage_records_agent_id_fkey"
            columns: ["agent_id"]
            isOneToOne: false
            referencedRelation: "ai_agents"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "ai_usage_records_conversation_id_fkey"
            columns: ["conversation_id"]
            isOneToOne: false
            referencedRelation: "conversations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "ai_usage_records_interaction_id_fkey"
            columns: ["interaction_id"]
            isOneToOne: false
            referencedRelation: "ai_interactions"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "ai_usage_records_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
        ]
      }
      api_idempotency_keys: {
        Row: {
          api_key_id: string
          created_at: string
          endpoint: string
          expires_at: string
          id: string
          idempotency_key: string
          organization_id: string
          request_fingerprint: string
          response_body: Json
          response_status: number
        }
        Insert: {
          api_key_id: string
          created_at?: string
          endpoint: string
          expires_at?: string
          id?: string
          idempotency_key: string
          organization_id: string
          request_fingerprint: string
          response_body: Json
          response_status: number
        }
        Update: {
          api_key_id?: string
          created_at?: string
          endpoint?: string
          expires_at?: string
          id?: string
          idempotency_key?: string
          organization_id?: string
          request_fingerprint?: string
          response_body?: Json
          response_status?: number
        }
        Relationships: [
          {
            foreignKeyName: "api_idempotency_keys_api_key_id_fkey"
            columns: ["api_key_id"]
            isOneToOne: false
            referencedRelation: "api_keys"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "api_idempotency_keys_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
        ]
      }
      api_key_auth_failures: {
        Row: {
          bucket_key: string
          count: number
          first_seen_at: string
          window_start: string
        }
        Insert: {
          bucket_key: string
          count?: number
          first_seen_at?: string
          window_start: string
        }
        Update: {
          bucket_key?: string
          count?: number
          first_seen_at?: string
          window_start?: string
        }
        Relationships: []
      }
      api_key_credentials: {
        Row: {
          api_key_id: string
          created_at: string
          key_hash: string
          key_version: number
        }
        Insert: {
          api_key_id: string
          created_at?: string
          key_hash: string
          key_version?: number
        }
        Update: {
          api_key_id?: string
          created_at?: string
          key_hash?: string
          key_version?: number
        }
        Relationships: [
          {
            foreignKeyName: "api_key_credentials_api_key_id_fkey"
            columns: ["api_key_id"]
            isOneToOne: true
            referencedRelation: "api_keys"
            referencedColumns: ["id"]
          },
        ]
      }
      api_keys: {
        Row: {
          created_at: string
          created_by: string | null
          expires_at: string | null
          id: string
          key_hint: string
          key_prefix: string
          last_used_at: string | null
          name: string
          organization_id: string
          revoked_at: string | null
          revoked_by: string | null
          scopes: string[]
          status: Database["public"]["Enums"]["api_key_status"]
          updated_at: string
        }
        Insert: {
          created_at?: string
          created_by?: string | null
          expires_at?: string | null
          id?: string
          key_hint: string
          key_prefix: string
          last_used_at?: string | null
          name: string
          organization_id: string
          revoked_at?: string | null
          revoked_by?: string | null
          scopes?: string[]
          status?: Database["public"]["Enums"]["api_key_status"]
          updated_at?: string
        }
        Update: {
          created_at?: string
          created_by?: string | null
          expires_at?: string | null
          id?: string
          key_hint?: string
          key_prefix?: string
          last_used_at?: string | null
          name?: string
          organization_id?: string
          revoked_at?: string | null
          revoked_by?: string | null
          scopes?: string[]
          status?: Database["public"]["Enums"]["api_key_status"]
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "api_keys_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
        ]
      }
      api_rate_limits: {
        Row: {
          api_key_id: string
          bucket_kind: string
          count: number
          organization_id: string
          window_start: string
        }
        Insert: {
          api_key_id: string
          bucket_kind: string
          count?: number
          organization_id: string
          window_start: string
        }
        Update: {
          api_key_id?: string
          bucket_kind?: string
          count?: number
          organization_id?: string
          window_start?: string
        }
        Relationships: []
      }
      audit_logs: {
        Row: {
          action: string
          actor_user_id: string | null
          created_at: string
          entity_id: string | null
          entity_type: string | null
          id: string
          metadata: Json | null
          organization_id: string
        }
        Insert: {
          action: string
          actor_user_id?: string | null
          created_at?: string
          entity_id?: string | null
          entity_type?: string | null
          id?: string
          metadata?: Json | null
          organization_id: string
        }
        Update: {
          action?: string
          actor_user_id?: string | null
          created_at?: string
          entity_id?: string | null
          entity_type?: string | null
          id?: string
          metadata?: Json | null
          organization_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "audit_logs_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
        ]
      }
      automation_event_queue: {
        Row: {
          attempt_count: number
          chain_depth: number
          claim_expires_at: string | null
          created_at: string
          entity_id: string | null
          entity_type: string
          event_id: string
          event_type: string
          id: string
          last_error: string | null
          next_attempt_at: string
          organization_id: string
          origin: string
          payload: Json
          processed_at: string | null
          status: string
        }
        Insert: {
          attempt_count?: number
          chain_depth?: number
          claim_expires_at?: string | null
          created_at?: string
          entity_id?: string | null
          entity_type: string
          event_id: string
          event_type: string
          id?: string
          last_error?: string | null
          next_attempt_at?: string
          organization_id: string
          origin?: string
          payload: Json
          processed_at?: string | null
          status?: string
        }
        Update: {
          attempt_count?: number
          chain_depth?: number
          claim_expires_at?: string | null
          created_at?: string
          entity_id?: string | null
          entity_type?: string
          event_id?: string
          event_type?: string
          id?: string
          last_error?: string | null
          next_attempt_at?: string
          organization_id?: string
          origin?: string
          payload?: Json
          processed_at?: string | null
          status?: string
        }
        Relationships: [
          {
            foreignKeyName: "automation_event_queue_event_id_fkey"
            columns: ["event_id"]
            isOneToOne: true
            referencedRelation: "event_outbox"
            referencedColumns: ["id"]
          },
        ]
      }
      automation_run_steps: {
        Row: {
          automation_run_id: string
          completed_at: string | null
          created_at: string
          error_summary: string | null
          id: string
          input_summary: Json | null
          organization_id: string
          output_summary: Json | null
          started_at: string | null
          status: string
          step_index: number
          step_name: string | null
          step_type: string
        }
        Insert: {
          automation_run_id: string
          completed_at?: string | null
          created_at?: string
          error_summary?: string | null
          id?: string
          input_summary?: Json | null
          organization_id: string
          output_summary?: Json | null
          started_at?: string | null
          status: string
          step_index: number
          step_name?: string | null
          step_type: string
        }
        Update: {
          automation_run_id?: string
          completed_at?: string | null
          created_at?: string
          error_summary?: string | null
          id?: string
          input_summary?: Json | null
          organization_id?: string
          output_summary?: Json | null
          started_at?: string | null
          status?: string
          step_index?: number
          step_name?: string | null
          step_type?: string
        }
        Relationships: [
          {
            foreignKeyName: "automation_run_steps_automation_run_id_fkey"
            columns: ["automation_run_id"]
            isOneToOne: false
            referencedRelation: "automation_runs"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "automation_run_steps_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
        ]
      }
      automation_runs: {
        Row: {
          automation_id: string
          chain_depth: number
          completed_at: string | null
          created_at: string
          error_summary: string | null
          id: string
          organization_id: string
          skipped_reason: string | null
          source_event_id: string | null
          started_at: string | null
          status: string
          trigger_type: string
        }
        Insert: {
          automation_id: string
          chain_depth?: number
          completed_at?: string | null
          created_at?: string
          error_summary?: string | null
          id?: string
          organization_id: string
          skipped_reason?: string | null
          source_event_id?: string | null
          started_at?: string | null
          status: string
          trigger_type: string
        }
        Update: {
          automation_id?: string
          chain_depth?: number
          completed_at?: string | null
          created_at?: string
          error_summary?: string | null
          id?: string
          organization_id?: string
          skipped_reason?: string | null
          source_event_id?: string | null
          started_at?: string | null
          status?: string
          trigger_type?: string
        }
        Relationships: [
          {
            foreignKeyName: "automation_runs_automation_id_fkey"
            columns: ["automation_id"]
            isOneToOne: false
            referencedRelation: "automations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "automation_runs_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
        ]
      }
      automations: {
        Row: {
          actions: Json | null
          conditions: Json
          created_at: string
          created_by: string | null
          description: string | null
          id: string
          last_run_at: string | null
          name: string
          organization_id: string
          run_count: number
          status: Database["public"]["Enums"]["automation_status"]
          trigger: Json | null
          trigger_config: Json
          trigger_type: string | null
          updated_at: string
        }
        Insert: {
          actions?: Json | null
          conditions?: Json
          created_at?: string
          created_by?: string | null
          description?: string | null
          id?: string
          last_run_at?: string | null
          name: string
          organization_id: string
          run_count?: number
          status?: Database["public"]["Enums"]["automation_status"]
          trigger?: Json | null
          trigger_config?: Json
          trigger_type?: string | null
          updated_at?: string
        }
        Update: {
          actions?: Json | null
          conditions?: Json
          created_at?: string
          created_by?: string | null
          description?: string | null
          id?: string
          last_run_at?: string | null
          name?: string
          organization_id?: string
          run_count?: number
          status?: Database["public"]["Enums"]["automation_status"]
          trigger?: Json | null
          trigger_config?: Json
          trigger_type?: string | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "automations_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
        ]
      }
      billing_entitlements: {
        Row: {
          bool_value: boolean | null
          created_at: string
          feature_key: string
          id: string
          num_value: number | null
          plan_id: string
          updated_at: string
          value_type: string
        }
        Insert: {
          bool_value?: boolean | null
          created_at?: string
          feature_key: string
          id?: string
          num_value?: number | null
          plan_id: string
          updated_at?: string
          value_type: string
        }
        Update: {
          bool_value?: boolean | null
          created_at?: string
          feature_key?: string
          id?: string
          num_value?: number | null
          plan_id?: string
          updated_at?: string
          value_type?: string
        }
        Relationships: [
          {
            foreignKeyName: "billing_entitlements_plan_id_fkey"
            columns: ["plan_id"]
            isOneToOne: false
            referencedRelation: "billing_plans"
            referencedColumns: ["id"]
          },
        ]
      }
      billing_plan_prices: {
        Row: {
          created_at: string
          currency: string
          id: string
          interval: string
          plan_id: string
          provider: string
          provider_price_id: string | null
          status: string
          unit_amount: number | null
          updated_at: string
        }
        Insert: {
          created_at?: string
          currency?: string
          id?: string
          interval: string
          plan_id: string
          provider?: string
          provider_price_id?: string | null
          status?: string
          unit_amount?: number | null
          updated_at?: string
        }
        Update: {
          created_at?: string
          currency?: string
          id?: string
          interval?: string
          plan_id?: string
          provider?: string
          provider_price_id?: string | null
          status?: string
          unit_amount?: number | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "billing_plan_prices_plan_id_fkey"
            columns: ["plan_id"]
            isOneToOne: false
            referencedRelation: "billing_plans"
            referencedColumns: ["id"]
          },
        ]
      }
      billing_plans: {
        Row: {
          code: string
          created_at: string
          description: string | null
          id: string
          is_internal: boolean
          is_public: boolean
          name: string
          status: string
          tier: number
          updated_at: string
        }
        Insert: {
          code: string
          created_at?: string
          description?: string | null
          id?: string
          is_internal?: boolean
          is_public?: boolean
          name: string
          status?: string
          tier?: number
          updated_at?: string
        }
        Update: {
          code?: string
          created_at?: string
          description?: string | null
          id?: string
          is_internal?: boolean
          is_public?: boolean
          name?: string
          status?: string
          tier?: number
          updated_at?: string
        }
        Relationships: []
      }
      billing_provider_events: {
        Row: {
          created_at: string
          error: string | null
          event_created_at: string | null
          event_type: string
          id: string
          organization_id: string | null
          payload: Json
          processed_at: string | null
          provider: string
          provider_event_id: string
          status: string
        }
        Insert: {
          created_at?: string
          error?: string | null
          event_created_at?: string | null
          event_type: string
          id?: string
          organization_id?: string | null
          payload?: Json
          processed_at?: string | null
          provider: string
          provider_event_id: string
          status?: string
        }
        Update: {
          created_at?: string
          error?: string | null
          event_created_at?: string | null
          event_type?: string
          id?: string
          organization_id?: string | null
          payload?: Json
          processed_at?: string | null
          provider?: string
          provider_event_id?: string
          status?: string
        }
        Relationships: [
          {
            foreignKeyName: "billing_provider_events_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
        ]
      }
      billing_usage_ledger: {
        Row: {
          created_at: string
          id: string
          idempotency_key: string
          metadata: Json
          metric: string
          occurred_at: string
          organization_id: string
          period_end: string | null
          period_start: string | null
          quantity: number
          source_id: string | null
          source_type: string
        }
        Insert: {
          created_at?: string
          id?: string
          idempotency_key: string
          metadata?: Json
          metric: string
          occurred_at?: string
          organization_id: string
          period_end?: string | null
          period_start?: string | null
          quantity: number
          source_id?: string | null
          source_type: string
        }
        Update: {
          created_at?: string
          id?: string
          idempotency_key?: string
          metadata?: Json
          metric?: string
          occurred_at?: string
          organization_id?: string
          period_end?: string | null
          period_start?: string | null
          quantity?: number
          source_id?: string | null
          source_type?: string
        }
        Relationships: [
          {
            foreignKeyName: "billing_usage_ledger_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
        ]
      }
      business_hours: {
        Row: {
          after_hours_behavior: string
          channel_account_id: string | null
          created_at: string
          id: string
          organization_id: string
          schedule: Json
          timezone: string
          updated_at: string
        }
        Insert: {
          after_hours_behavior?: string
          channel_account_id?: string | null
          created_at?: string
          id?: string
          organization_id: string
          schedule?: Json
          timezone?: string
          updated_at?: string
        }
        Update: {
          after_hours_behavior?: string
          channel_account_id?: string | null
          created_at?: string
          id?: string
          organization_id?: string
          schedule?: Json
          timezone?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "business_hours_channel_account_id_fkey"
            columns: ["channel_account_id"]
            isOneToOne: false
            referencedRelation: "channel_accounts"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "business_hours_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
        ]
      }
      channel_accounts: {
        Row: {
          channel: Database["public"]["Enums"]["conversation_channel"]
          configuration: Json
          connected_at: string | null
          created_at: string
          created_by: string | null
          default_agent_id: string | null
          default_ai_mode:
            | Database["public"]["Enums"]["conversation_mode"]
            | null
          default_team_id: string | null
          id: string
          last_error: string | null
          last_error_at: string | null
          last_sync_at: string | null
          name: string
          organization_id: string
          status: Database["public"]["Enums"]["channel_account_status"]
          updated_at: string
        }
        Insert: {
          channel: Database["public"]["Enums"]["conversation_channel"]
          configuration?: Json
          connected_at?: string | null
          created_at?: string
          created_by?: string | null
          default_agent_id?: string | null
          default_ai_mode?:
            | Database["public"]["Enums"]["conversation_mode"]
            | null
          default_team_id?: string | null
          id?: string
          last_error?: string | null
          last_error_at?: string | null
          last_sync_at?: string | null
          name: string
          organization_id: string
          status?: Database["public"]["Enums"]["channel_account_status"]
          updated_at?: string
        }
        Update: {
          channel?: Database["public"]["Enums"]["conversation_channel"]
          configuration?: Json
          connected_at?: string | null
          created_at?: string
          created_by?: string | null
          default_agent_id?: string | null
          default_ai_mode?:
            | Database["public"]["Enums"]["conversation_mode"]
            | null
          default_team_id?: string | null
          id?: string
          last_error?: string | null
          last_error_at?: string | null
          last_sync_at?: string | null
          name?: string
          organization_id?: string
          status?: Database["public"]["Enums"]["channel_account_status"]
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "channel_accounts_default_agent_id_fkey"
            columns: ["default_agent_id"]
            isOneToOne: false
            referencedRelation: "ai_agents"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "channel_accounts_default_team_id_fkey"
            columns: ["default_team_id"]
            isOneToOne: false
            referencedRelation: "teams"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "channel_accounts_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
        ]
      }
      chat_visitors: {
        Row: {
          channel_account_id: string
          customer_id: string | null
          email: string | null
          first_seen_at: string
          id: string
          ip_hash: string | null
          last_seen_at: string
          metadata: Json
          name: string | null
          organization_id: string
          user_agent: string | null
        }
        Insert: {
          channel_account_id: string
          customer_id?: string | null
          email?: string | null
          first_seen_at?: string
          id?: string
          ip_hash?: string | null
          last_seen_at?: string
          metadata?: Json
          name?: string | null
          organization_id: string
          user_agent?: string | null
        }
        Update: {
          channel_account_id?: string
          customer_id?: string | null
          email?: string | null
          first_seen_at?: string
          id?: string
          ip_hash?: string | null
          last_seen_at?: string
          metadata?: Json
          name?: string | null
          organization_id?: string
          user_agent?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "chat_visitors_channel_account_id_fkey"
            columns: ["channel_account_id"]
            isOneToOne: false
            referencedRelation: "channel_accounts"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "chat_visitors_customer_id_fkey"
            columns: ["customer_id"]
            isOneToOne: false
            referencedRelation: "customers"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "chat_visitors_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
        ]
      }
      chat_widget_settings: {
        Row: {
          allowed_domains: string[]
          brand_color: string | null
          channel_account_id: string
          created_at: string
          csat_enabled: boolean
          enabled: boolean
          launcher_position: string
          logo_url: string | null
          offline_message: string | null
          organization_id: string
          public_key: string
          require_email: boolean
          require_name: boolean
          updated_at: string
          welcome_message: string | null
          welcome_title: string | null
        }
        Insert: {
          allowed_domains?: string[]
          brand_color?: string | null
          channel_account_id: string
          created_at?: string
          csat_enabled?: boolean
          enabled?: boolean
          launcher_position?: string
          logo_url?: string | null
          offline_message?: string | null
          organization_id: string
          public_key?: string
          require_email?: boolean
          require_name?: boolean
          updated_at?: string
          welcome_message?: string | null
          welcome_title?: string | null
        }
        Update: {
          allowed_domains?: string[]
          brand_color?: string | null
          channel_account_id?: string
          created_at?: string
          csat_enabled?: boolean
          enabled?: boolean
          launcher_position?: string
          logo_url?: string | null
          offline_message?: string | null
          organization_id?: string
          public_key?: string
          require_email?: boolean
          require_name?: boolean
          updated_at?: string
          welcome_message?: string | null
          welcome_title?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "chat_widget_settings_channel_account_id_fkey"
            columns: ["channel_account_id"]
            isOneToOne: true
            referencedRelation: "channel_accounts"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "chat_widget_settings_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
        ]
      }
      companies: {
        Row: {
          created_at: string
          domain: string | null
          id: string
          industry: string | null
          name: string
          notes: string | null
          organization_id: string
          size: string | null
          updated_at: string
          website: string | null
        }
        Insert: {
          created_at?: string
          domain?: string | null
          id?: string
          industry?: string | null
          name: string
          notes?: string | null
          organization_id: string
          size?: string | null
          updated_at?: string
          website?: string | null
        }
        Update: {
          created_at?: string
          domain?: string | null
          id?: string
          industry?: string | null
          name?: string
          notes?: string | null
          organization_id?: string
          size?: string | null
          updated_at?: string
          website?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "companies_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
        ]
      }
      conversation_events: {
        Row: {
          actor_user_id: string | null
          conversation_id: string
          created_at: string
          event_type: string
          id: string
          metadata: Json | null
          organization_id: string
        }
        Insert: {
          actor_user_id?: string | null
          conversation_id: string
          created_at?: string
          event_type: string
          id?: string
          metadata?: Json | null
          organization_id: string
        }
        Update: {
          actor_user_id?: string | null
          conversation_id?: string
          created_at?: string
          event_type?: string
          id?: string
          metadata?: Json | null
          organization_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "conversation_events_conversation_id_fkey"
            columns: ["conversation_id"]
            isOneToOne: false
            referencedRelation: "conversations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "conversation_events_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
        ]
      }
      conversations: {
        Row: {
          ai_agent_id: string | null
          ai_auto_message_count: number | null
          ai_handled: boolean
          ai_mode: Database["public"]["Enums"]["conversation_mode"] | null
          ai_paused: boolean | null
          assigned_team_id: string | null
          assigned_user_id: string | null
          channel: Database["public"]["Enums"]["conversation_channel"]
          channel_account_id: string | null
          created_at: string
          customer_id: string | null
          detected_language: string | null
          external_thread_id: string | null
          id: string
          intent: string | null
          is_unread: boolean
          last_message_at: string
          last_message_preview: string | null
          message_count: number
          organization_id: string
          page_url: string | null
          priority: Database["public"]["Enums"]["conversation_priority"]
          referrer: string | null
          sentiment: string | null
          snooze_until: string | null
          status: Database["public"]["Enums"]["conversation_status"]
          subject: string | null
          updated_at: string
          visitor_id: string | null
        }
        Insert: {
          ai_agent_id?: string | null
          ai_auto_message_count?: number | null
          ai_handled?: boolean
          ai_mode?: Database["public"]["Enums"]["conversation_mode"] | null
          ai_paused?: boolean | null
          assigned_team_id?: string | null
          assigned_user_id?: string | null
          channel?: Database["public"]["Enums"]["conversation_channel"]
          channel_account_id?: string | null
          created_at?: string
          customer_id?: string | null
          detected_language?: string | null
          external_thread_id?: string | null
          id?: string
          intent?: string | null
          is_unread?: boolean
          last_message_at?: string
          last_message_preview?: string | null
          message_count?: number
          organization_id: string
          page_url?: string | null
          priority?: Database["public"]["Enums"]["conversation_priority"]
          referrer?: string | null
          sentiment?: string | null
          snooze_until?: string | null
          status?: Database["public"]["Enums"]["conversation_status"]
          subject?: string | null
          updated_at?: string
          visitor_id?: string | null
        }
        Update: {
          ai_agent_id?: string | null
          ai_auto_message_count?: number | null
          ai_handled?: boolean
          ai_mode?: Database["public"]["Enums"]["conversation_mode"] | null
          ai_paused?: boolean | null
          assigned_team_id?: string | null
          assigned_user_id?: string | null
          channel?: Database["public"]["Enums"]["conversation_channel"]
          channel_account_id?: string | null
          created_at?: string
          customer_id?: string | null
          detected_language?: string | null
          external_thread_id?: string | null
          id?: string
          intent?: string | null
          is_unread?: boolean
          last_message_at?: string
          last_message_preview?: string | null
          message_count?: number
          organization_id?: string
          page_url?: string | null
          priority?: Database["public"]["Enums"]["conversation_priority"]
          referrer?: string | null
          sentiment?: string | null
          snooze_until?: string | null
          status?: Database["public"]["Enums"]["conversation_status"]
          subject?: string | null
          updated_at?: string
          visitor_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "conversations_ai_agent_id_fkey"
            columns: ["ai_agent_id"]
            isOneToOne: false
            referencedRelation: "ai_agents"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "conversations_assigned_team_id_fkey"
            columns: ["assigned_team_id"]
            isOneToOne: false
            referencedRelation: "teams"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "conversations_channel_account_id_fkey"
            columns: ["channel_account_id"]
            isOneToOne: false
            referencedRelation: "channel_accounts"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "conversations_customer_id_fkey"
            columns: ["customer_id"]
            isOneToOne: false
            referencedRelation: "customers"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "conversations_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "conversations_visitor_id_fkey"
            columns: ["visitor_id"]
            isOneToOne: false
            referencedRelation: "chat_visitors"
            referencedColumns: ["id"]
          },
        ]
      }
      customers: {
        Row: {
          avatar_url: string | null
          company_id: string | null
          created_at: string
          email: string | null
          full_name: string
          id: string
          lifetime_value: number | null
          location: string | null
          notes: string | null
          organization_id: string
          phone: string | null
          updated_at: string
        }
        Insert: {
          avatar_url?: string | null
          company_id?: string | null
          created_at?: string
          email?: string | null
          full_name: string
          id?: string
          lifetime_value?: number | null
          location?: string | null
          notes?: string | null
          organization_id: string
          phone?: string | null
          updated_at?: string
        }
        Update: {
          avatar_url?: string | null
          company_id?: string | null
          created_at?: string
          email?: string | null
          full_name?: string
          id?: string
          lifetime_value?: number | null
          location?: string | null
          notes?: string | null
          organization_id?: string
          phone?: string | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "customers_company_id_fkey"
            columns: ["company_id"]
            isOneToOne: false
            referencedRelation: "companies"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "customers_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
        ]
      }
      email_channel_settings: {
        Row: {
          channel_account_id: string
          created_at: string
          domain_verified: boolean
          domain_verified_at: string | null
          inbound_verified: boolean
          inbound_verified_at: string | null
          organization_id: string
          provider: string
          provider_domain_id: string | null
          reply_from_name: string | null
          sending_domain: string | null
          signature_html: string | null
          signature_text: string | null
          support_address: string
          updated_at: string
        }
        Insert: {
          channel_account_id: string
          created_at?: string
          domain_verified?: boolean
          domain_verified_at?: string | null
          inbound_verified?: boolean
          inbound_verified_at?: string | null
          organization_id: string
          provider?: string
          provider_domain_id?: string | null
          reply_from_name?: string | null
          sending_domain?: string | null
          signature_html?: string | null
          signature_text?: string | null
          support_address: string
          updated_at?: string
        }
        Update: {
          channel_account_id?: string
          created_at?: string
          domain_verified?: boolean
          domain_verified_at?: string | null
          inbound_verified?: boolean
          inbound_verified_at?: string | null
          organization_id?: string
          provider?: string
          provider_domain_id?: string | null
          reply_from_name?: string | null
          sending_domain?: string | null
          signature_html?: string | null
          signature_text?: string | null
          support_address?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "email_channel_settings_channel_account_id_fkey"
            columns: ["channel_account_id"]
            isOneToOne: true
            referencedRelation: "channel_accounts"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "email_channel_settings_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
        ]
      }
      entity_tags: {
        Row: {
          created_at: string
          entity_id: string
          entity_type: string
          id: string
          organization_id: string
          tag_id: string
        }
        Insert: {
          created_at?: string
          entity_id: string
          entity_type: string
          id?: string
          organization_id: string
          tag_id: string
        }
        Update: {
          created_at?: string
          entity_id?: string
          entity_type?: string
          id?: string
          organization_id?: string
          tag_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "entity_tags_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "entity_tags_tag_id_fkey"
            columns: ["tag_id"]
            isOneToOne: false
            referencedRelation: "tags"
            referencedColumns: ["id"]
          },
        ]
      }
      event_outbox: {
        Row: {
          attempt_count: number
          chain_depth: number
          claim_expires_at: string | null
          created_at: string
          dedupe_key: string | null
          entity_id: string | null
          entity_type: string
          event_type: string
          id: string
          last_error: string | null
          next_attempt_at: string
          organization_id: string
          origin: string
          origin_actor_id: string | null
          origin_automation_run_id: string | null
          payload: Json
          processed_at: string | null
          status: string
        }
        Insert: {
          attempt_count?: number
          chain_depth?: number
          claim_expires_at?: string | null
          created_at?: string
          dedupe_key?: string | null
          entity_id?: string | null
          entity_type: string
          event_type: string
          id?: string
          last_error?: string | null
          next_attempt_at?: string
          organization_id: string
          origin?: string
          origin_actor_id?: string | null
          origin_automation_run_id?: string | null
          payload?: Json
          processed_at?: string | null
          status?: string
        }
        Update: {
          attempt_count?: number
          chain_depth?: number
          claim_expires_at?: string | null
          created_at?: string
          dedupe_key?: string | null
          entity_id?: string | null
          entity_type?: string
          event_type?: string
          id?: string
          last_error?: string | null
          next_attempt_at?: string
          organization_id?: string
          origin?: string
          origin_actor_id?: string | null
          origin_automation_run_id?: string | null
          payload?: Json
          processed_at?: string | null
          status?: string
        }
        Relationships: [
          {
            foreignKeyName: "event_outbox_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
        ]
      }
      inbound_email_events: {
        Row: {
          channel_account_id: string | null
          message_id: string | null
          organization_id: string | null
          provider: string
          provider_event_id: string
          raw_headers: Json | null
          received_at: string
        }
        Insert: {
          channel_account_id?: string | null
          message_id?: string | null
          organization_id?: string | null
          provider: string
          provider_event_id: string
          raw_headers?: Json | null
          received_at?: string
        }
        Update: {
          channel_account_id?: string | null
          message_id?: string | null
          organization_id?: string | null
          provider?: string
          provider_event_id?: string
          raw_headers?: Json | null
          received_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "inbound_email_events_channel_account_id_fkey"
            columns: ["channel_account_id"]
            isOneToOne: false
            referencedRelation: "channel_accounts"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "inbound_email_events_message_id_fkey"
            columns: ["message_id"]
            isOneToOne: false
            referencedRelation: "messages"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "inbound_email_events_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
        ]
      }
      internal_secrets: {
        Row: {
          created_at: string
          name: string
          rotated_at: string | null
          value: string
        }
        Insert: {
          created_at?: string
          name: string
          rotated_at?: string | null
          value: string
        }
        Update: {
          created_at?: string
          name?: string
          rotated_at?: string | null
          value?: string
        }
        Relationships: []
      }
      knowledge_articles: {
        Row: {
          body: string | null
          created_at: string
          embedding_generated_at: string | null
          excerpt: string | null
          id: string
          organization_id: string
          published_at: string | null
          slug: string | null
          source_id: string | null
          status: Database["public"]["Enums"]["knowledge_article_status"]
          title: string
          updated_at: string
          url: string | null
          visibility: Database["public"]["Enums"]["knowledge_visibility"]
        }
        Insert: {
          body?: string | null
          created_at?: string
          embedding_generated_at?: string | null
          excerpt?: string | null
          id?: string
          organization_id: string
          published_at?: string | null
          slug?: string | null
          source_id?: string | null
          status?: Database["public"]["Enums"]["knowledge_article_status"]
          title: string
          updated_at?: string
          url?: string | null
          visibility?: Database["public"]["Enums"]["knowledge_visibility"]
        }
        Update: {
          body?: string | null
          created_at?: string
          embedding_generated_at?: string | null
          excerpt?: string | null
          id?: string
          organization_id?: string
          published_at?: string | null
          slug?: string | null
          source_id?: string | null
          status?: Database["public"]["Enums"]["knowledge_article_status"]
          title?: string
          updated_at?: string
          url?: string | null
          visibility?: Database["public"]["Enums"]["knowledge_visibility"]
        }
        Relationships: [
          {
            foreignKeyName: "knowledge_articles_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "knowledge_articles_source_id_fkey"
            columns: ["source_id"]
            isOneToOne: false
            referencedRelation: "knowledge_sources"
            referencedColumns: ["id"]
          },
        ]
      }
      knowledge_chunks: {
        Row: {
          content: string
          created_at: string
          embedding: string | null
          id: string
          knowledge_article_id: string | null
          knowledge_source_id: string | null
          metadata: Json
          organization_id: string
          token_estimate: number | null
          updated_at: string
        }
        Insert: {
          content: string
          created_at?: string
          embedding?: string | null
          id?: string
          knowledge_article_id?: string | null
          knowledge_source_id?: string | null
          metadata?: Json
          organization_id: string
          token_estimate?: number | null
          updated_at?: string
        }
        Update: {
          content?: string
          created_at?: string
          embedding?: string | null
          id?: string
          knowledge_article_id?: string | null
          knowledge_source_id?: string | null
          metadata?: Json
          organization_id?: string
          token_estimate?: number | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "knowledge_chunks_knowledge_article_id_fkey"
            columns: ["knowledge_article_id"]
            isOneToOne: false
            referencedRelation: "knowledge_articles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "knowledge_chunks_knowledge_source_id_fkey"
            columns: ["knowledge_source_id"]
            isOneToOne: false
            referencedRelation: "knowledge_sources"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "knowledge_chunks_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
        ]
      }
      knowledge_gaps: {
        Row: {
          created_at: string
          example_customer_message: string | null
          first_seen_at: string
          frequency: number
          id: string
          last_seen_at: string
          normalized_question: string
          organization_id: string
          related_conversation_id: string | null
          resolved_article_id: string | null
          status: Database["public"]["Enums"]["knowledge_gap_status"]
          suggested_title: string | null
          updated_at: string
        }
        Insert: {
          created_at?: string
          example_customer_message?: string | null
          first_seen_at?: string
          frequency?: number
          id?: string
          last_seen_at?: string
          normalized_question: string
          organization_id: string
          related_conversation_id?: string | null
          resolved_article_id?: string | null
          status?: Database["public"]["Enums"]["knowledge_gap_status"]
          suggested_title?: string | null
          updated_at?: string
        }
        Update: {
          created_at?: string
          example_customer_message?: string | null
          first_seen_at?: string
          frequency?: number
          id?: string
          last_seen_at?: string
          normalized_question?: string
          organization_id?: string
          related_conversation_id?: string | null
          resolved_article_id?: string | null
          status?: Database["public"]["Enums"]["knowledge_gap_status"]
          suggested_title?: string | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "knowledge_gaps_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "knowledge_gaps_related_conversation_id_fkey"
            columns: ["related_conversation_id"]
            isOneToOne: false
            referencedRelation: "conversations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "knowledge_gaps_resolved_article_id_fkey"
            columns: ["resolved_article_id"]
            isOneToOne: false
            referencedRelation: "knowledge_articles"
            referencedColumns: ["id"]
          },
        ]
      }
      knowledge_sources: {
        Row: {
          article_count: number | null
          created_at: string
          id: string
          kind: Database["public"]["Enums"]["knowledge_source_kind"]
          last_synced_at: string | null
          location: string | null
          name: string
          organization_id: string
          status: Database["public"]["Enums"]["knowledge_source_status"]
        }
        Insert: {
          article_count?: number | null
          created_at?: string
          id?: string
          kind?: Database["public"]["Enums"]["knowledge_source_kind"]
          last_synced_at?: string | null
          location?: string | null
          name: string
          organization_id: string
          status?: Database["public"]["Enums"]["knowledge_source_status"]
        }
        Update: {
          article_count?: number | null
          created_at?: string
          id?: string
          kind?: Database["public"]["Enums"]["knowledge_source_kind"]
          last_synced_at?: string | null
          location?: string | null
          name?: string
          organization_id?: string
          status?: Database["public"]["Enums"]["knowledge_source_status"]
        }
        Relationships: [
          {
            foreignKeyName: "knowledge_sources_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
        ]
      }
      message_attachments: {
        Row: {
          checksum: string | null
          content_type: string | null
          conversation_id: string | null
          created_at: string
          filename: string
          id: string
          message_id: string | null
          organization_id: string
          provider_url: string | null
          size_bytes: number | null
          storage_path: string | null
        }
        Insert: {
          checksum?: string | null
          content_type?: string | null
          conversation_id?: string | null
          created_at?: string
          filename: string
          id?: string
          message_id?: string | null
          organization_id: string
          provider_url?: string | null
          size_bytes?: number | null
          storage_path?: string | null
        }
        Update: {
          checksum?: string | null
          content_type?: string | null
          conversation_id?: string | null
          created_at?: string
          filename?: string
          id?: string
          message_id?: string | null
          organization_id?: string
          provider_url?: string | null
          size_bytes?: number | null
          storage_path?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "message_attachments_conversation_id_fkey"
            columns: ["conversation_id"]
            isOneToOne: false
            referencedRelation: "conversations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "message_attachments_message_id_fkey"
            columns: ["message_id"]
            isOneToOne: false
            referencedRelation: "messages"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "message_attachments_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
        ]
      }
      messages: {
        Row: {
          attachments: Json
          author_name: string | null
          author_user_id: string | null
          body: string
          cc_addresses: string[] | null
          conversation_id: string
          created_at: string
          delivered_at: string | null
          delivery_status: Database["public"]["Enums"]["message_delivery_status"]
          error_detail: string | null
          from_address: string | null
          html_body: string | null
          id: string
          in_reply_to: string | null
          is_internal: boolean
          kind: Database["public"]["Enums"]["message_kind"]
          organization_id: string
          provider_message_id: string | null
          sent_at: string | null
          subject: string | null
          to_addresses: string[] | null
        }
        Insert: {
          attachments?: Json
          author_name?: string | null
          author_user_id?: string | null
          body: string
          cc_addresses?: string[] | null
          conversation_id: string
          created_at?: string
          delivered_at?: string | null
          delivery_status?: Database["public"]["Enums"]["message_delivery_status"]
          error_detail?: string | null
          from_address?: string | null
          html_body?: string | null
          id?: string
          in_reply_to?: string | null
          is_internal?: boolean
          kind: Database["public"]["Enums"]["message_kind"]
          organization_id: string
          provider_message_id?: string | null
          sent_at?: string | null
          subject?: string | null
          to_addresses?: string[] | null
        }
        Update: {
          attachments?: Json
          author_name?: string | null
          author_user_id?: string | null
          body?: string
          cc_addresses?: string[] | null
          conversation_id?: string
          created_at?: string
          delivered_at?: string | null
          delivery_status?: Database["public"]["Enums"]["message_delivery_status"]
          error_detail?: string | null
          from_address?: string | null
          html_body?: string | null
          id?: string
          in_reply_to?: string | null
          is_internal?: boolean
          kind?: Database["public"]["Enums"]["message_kind"]
          organization_id?: string
          provider_message_id?: string | null
          sent_at?: string | null
          subject?: string | null
          to_addresses?: string[] | null
        }
        Relationships: [
          {
            foreignKeyName: "messages_conversation_id_fkey"
            columns: ["conversation_id"]
            isOneToOne: false
            referencedRelation: "conversations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "messages_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
        ]
      }
      notifications: {
        Row: {
          body: string | null
          created_at: string
          id: string
          is_read: boolean
          kind: string
          link: string | null
          organization_id: string
          title: string
          user_id: string
        }
        Insert: {
          body?: string | null
          created_at?: string
          id?: string
          is_read?: boolean
          kind: string
          link?: string | null
          organization_id: string
          title: string
          user_id: string
        }
        Update: {
          body?: string | null
          created_at?: string
          id?: string
          is_read?: boolean
          kind?: string
          link?: string | null
          organization_id?: string
          title?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "notifications_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
        ]
      }
      org_notification_settings: {
        Row: {
          created_at: string
          notification_email: string | null
          notify_on_escalation: boolean
          organization_id: string
          slack_webhook_url: string | null
          updated_at: string
        }
        Insert: {
          created_at?: string
          notification_email?: string | null
          notify_on_escalation?: boolean
          organization_id: string
          slack_webhook_url?: string | null
          updated_at?: string
        }
        Update: {
          created_at?: string
          notification_email?: string | null
          notify_on_escalation?: boolean
          organization_id?: string
          slack_webhook_url?: string | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "org_notification_settings_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: true
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
        ]
      }
      organization_entitlement_overrides: {
        Row: {
          bool_value: boolean | null
          created_at: string
          created_by: string | null
          feature_key: string
          id: string
          num_value: number | null
          organization_id: string
          reason: string | null
          updated_at: string
          value_type: string
        }
        Insert: {
          bool_value?: boolean | null
          created_at?: string
          created_by?: string | null
          feature_key: string
          id?: string
          num_value?: number | null
          organization_id: string
          reason?: string | null
          updated_at?: string
          value_type: string
        }
        Update: {
          bool_value?: boolean | null
          created_at?: string
          created_by?: string | null
          feature_key?: string
          id?: string
          num_value?: number | null
          organization_id?: string
          reason?: string | null
          updated_at?: string
          value_type?: string
        }
        Relationships: [
          {
            foreignKeyName: "organization_entitlement_overrides_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
        ]
      }
      organization_members: {
        Row: {
          created_at: string
          id: string
          invited_by: string | null
          invited_email: string | null
          organization_id: string
          role: Database["public"]["Enums"]["member_role"]
          status: string
          user_id: string
        }
        Insert: {
          created_at?: string
          id?: string
          invited_by?: string | null
          invited_email?: string | null
          organization_id: string
          role?: Database["public"]["Enums"]["member_role"]
          status?: string
          user_id: string
        }
        Update: {
          created_at?: string
          id?: string
          invited_by?: string | null
          invited_email?: string | null
          organization_id?: string
          role?: Database["public"]["Enums"]["member_role"]
          status?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "organization_members_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
        ]
      }
      organization_subscriptions: {
        Row: {
          cancel_at_period_end: boolean
          canceled_at: string | null
          created_at: string
          current_period_end: string | null
          current_period_start: string | null
          last_event_at: string | null
          last_event_id: string | null
          metadata: Json
          organization_id: string
          plan_id: string
          provider: string
          provider_customer_id: string | null
          provider_environment: string
          provider_price_id: string | null
          provider_subscription_id: string | null
          status: string
          trial_end: string | null
          trial_start: string | null
          updated_at: string
        }
        Insert: {
          cancel_at_period_end?: boolean
          canceled_at?: string | null
          created_at?: string
          current_period_end?: string | null
          current_period_start?: string | null
          last_event_at?: string | null
          last_event_id?: string | null
          metadata?: Json
          organization_id: string
          plan_id: string
          provider?: string
          provider_customer_id?: string | null
          provider_environment?: string
          provider_price_id?: string | null
          provider_subscription_id?: string | null
          status?: string
          trial_end?: string | null
          trial_start?: string | null
          updated_at?: string
        }
        Update: {
          cancel_at_period_end?: boolean
          canceled_at?: string | null
          created_at?: string
          current_period_end?: string | null
          current_period_start?: string | null
          last_event_at?: string | null
          last_event_id?: string | null
          metadata?: Json
          organization_id?: string
          plan_id?: string
          provider?: string
          provider_customer_id?: string | null
          provider_environment?: string
          provider_price_id?: string | null
          provider_subscription_id?: string | null
          status?: string
          trial_end?: string | null
          trial_start?: string | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "organization_subscriptions_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: true
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "organization_subscriptions_plan_id_fkey"
            columns: ["plan_id"]
            isOneToOne: false
            referencedRelation: "billing_plans"
            referencedColumns: ["id"]
          },
        ]
      }
      organizations: {
        Row: {
          brand_color: string | null
          country: string | null
          created_at: string
          created_by: string | null
          default_ai_agent_id: string | null
          default_ai_mode:
            | Database["public"]["Enums"]["conversation_mode"]
            | null
          id: string
          industry: string | null
          logo_url: string | null
          name: string
          onboarding: Json | null
          plan: string | null
          size: string | null
          slug: string | null
          timezone: string | null
          updated_at: string
          website: string | null
        }
        Insert: {
          brand_color?: string | null
          country?: string | null
          created_at?: string
          created_by?: string | null
          default_ai_agent_id?: string | null
          default_ai_mode?:
            | Database["public"]["Enums"]["conversation_mode"]
            | null
          id?: string
          industry?: string | null
          logo_url?: string | null
          name: string
          onboarding?: Json | null
          plan?: string | null
          size?: string | null
          slug?: string | null
          timezone?: string | null
          updated_at?: string
          website?: string | null
        }
        Update: {
          brand_color?: string | null
          country?: string | null
          created_at?: string
          created_by?: string | null
          default_ai_agent_id?: string | null
          default_ai_mode?:
            | Database["public"]["Enums"]["conversation_mode"]
            | null
          id?: string
          industry?: string | null
          logo_url?: string | null
          name?: string
          onboarding?: Json | null
          plan?: string | null
          size?: string | null
          slug?: string | null
          timezone?: string | null
          updated_at?: string
          website?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "organizations_default_ai_agent_id_fkey"
            columns: ["default_ai_agent_id"]
            isOneToOne: false
            referencedRelation: "ai_agents"
            referencedColumns: ["id"]
          },
        ]
      }
      portal_events: {
        Row: {
          created_at: string
          customer_id: string | null
          event_type: string
          id: string
          metadata: Json
          organization_id: string
        }
        Insert: {
          created_at?: string
          customer_id?: string | null
          event_type: string
          id?: string
          metadata?: Json
          organization_id: string
        }
        Update: {
          created_at?: string
          customer_id?: string | null
          event_type?: string
          id?: string
          metadata?: Json
          organization_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "portal_events_customer_id_fkey"
            columns: ["customer_id"]
            isOneToOne: false
            referencedRelation: "customers"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "portal_events_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
        ]
      }
      portal_rate_limits: {
        Row: {
          bucket_key: string
          bucket_kind: string
          count: number
          created_at: string
          id: string
          organization_id: string | null
          window_start: string
        }
        Insert: {
          bucket_key: string
          bucket_kind: string
          count?: number
          created_at?: string
          id?: string
          organization_id?: string | null
          window_start: string
        }
        Update: {
          bucket_key?: string
          bucket_kind?: string
          count?: number
          created_at?: string
          id?: string
          organization_id?: string | null
          window_start?: string
        }
        Relationships: [
          {
            foreignKeyName: "portal_rate_limits_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
        ]
      }
      portal_sessions: {
        Row: {
          consumed_at: string | null
          created_at: string
          created_ip_hash: string | null
          customer_id: string
          expires_at: string
          id: string
          last_used_at: string | null
          organization_id: string
          purpose: string
          token_hash: string
        }
        Insert: {
          consumed_at?: string | null
          created_at?: string
          created_ip_hash?: string | null
          customer_id: string
          expires_at: string
          id?: string
          last_used_at?: string | null
          organization_id: string
          purpose?: string
          token_hash: string
        }
        Update: {
          consumed_at?: string | null
          created_at?: string
          created_ip_hash?: string | null
          customer_id?: string
          expires_at?: string
          id?: string
          last_used_at?: string | null
          organization_id?: string
          purpose?: string
          token_hash?: string
        }
        Relationships: [
          {
            foreignKeyName: "portal_sessions_customer_id_fkey"
            columns: ["customer_id"]
            isOneToOne: false
            referencedRelation: "customers"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "portal_sessions_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
        ]
      }
      portal_settings: {
        Row: {
          ai_assistant_enabled: boolean
          ai_assistant_public: boolean
          allow_public_indexing: boolean
          brand_color: string | null
          conversations_enabled: boolean
          created_at: string
          enabled: boolean
          kb_enabled: boolean
          logo_url: string | null
          new_request_enabled: boolean
          organization_id: string
          portal_name: string | null
          require_auth_private: boolean
          support_description: string | null
          support_email_display: string | null
          tickets_enabled: boolean
          updated_at: string
          welcome_message: string | null
        }
        Insert: {
          ai_assistant_enabled?: boolean
          ai_assistant_public?: boolean
          allow_public_indexing?: boolean
          brand_color?: string | null
          conversations_enabled?: boolean
          created_at?: string
          enabled?: boolean
          kb_enabled?: boolean
          logo_url?: string | null
          new_request_enabled?: boolean
          organization_id: string
          portal_name?: string | null
          require_auth_private?: boolean
          support_description?: string | null
          support_email_display?: string | null
          tickets_enabled?: boolean
          updated_at?: string
          welcome_message?: string | null
        }
        Update: {
          ai_assistant_enabled?: boolean
          ai_assistant_public?: boolean
          allow_public_indexing?: boolean
          brand_color?: string | null
          conversations_enabled?: boolean
          created_at?: string
          enabled?: boolean
          kb_enabled?: boolean
          logo_url?: string | null
          new_request_enabled?: boolean
          organization_id?: string
          portal_name?: string | null
          require_auth_private?: boolean
          support_description?: string | null
          support_email_display?: string | null
          tickets_enabled?: boolean
          updated_at?: string
          welcome_message?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "portal_settings_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: true
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
        ]
      }
      profiles: {
        Row: {
          avatar_url: string | null
          created_at: string
          email: string | null
          full_name: string | null
          id: string
          onboarded_at: string | null
          timezone: string | null
          updated_at: string
        }
        Insert: {
          avatar_url?: string | null
          created_at?: string
          email?: string | null
          full_name?: string | null
          id: string
          onboarded_at?: string | null
          timezone?: string | null
          updated_at?: string
        }
        Update: {
          avatar_url?: string | null
          created_at?: string
          email?: string | null
          full_name?: string | null
          id?: string
          onboarded_at?: string | null
          timezone?: string | null
          updated_at?: string
        }
        Relationships: []
      }
      routing_rules: {
        Row: {
          actions: Json
          conditions: Json
          created_at: string
          enabled: boolean
          id: string
          name: string
          organization_id: string
          priority: number
          updated_at: string
        }
        Insert: {
          actions?: Json
          conditions?: Json
          created_at?: string
          enabled?: boolean
          id?: string
          name: string
          organization_id: string
          priority?: number
          updated_at?: string
        }
        Update: {
          actions?: Json
          conditions?: Json
          created_at?: string
          enabled?: boolean
          id?: string
          name?: string
          organization_id?: string
          priority?: number
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "routing_rules_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
        ]
      }
      tags: {
        Row: {
          color: string | null
          created_at: string
          id: string
          name: string
          organization_id: string
        }
        Insert: {
          color?: string | null
          created_at?: string
          id?: string
          name: string
          organization_id: string
        }
        Update: {
          color?: string | null
          created_at?: string
          id?: string
          name?: string
          organization_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "tags_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
        ]
      }
      tasks: {
        Row: {
          assigned_user_id: string | null
          created_at: string
          created_by: string | null
          description: string | null
          due_at: string | null
          id: string
          organization_id: string
          priority: Database["public"]["Enums"]["ticket_priority"]
          status: Database["public"]["Enums"]["task_status"]
          title: string
          updated_at: string
        }
        Insert: {
          assigned_user_id?: string | null
          created_at?: string
          created_by?: string | null
          description?: string | null
          due_at?: string | null
          id?: string
          organization_id: string
          priority?: Database["public"]["Enums"]["ticket_priority"]
          status?: Database["public"]["Enums"]["task_status"]
          title: string
          updated_at?: string
        }
        Update: {
          assigned_user_id?: string | null
          created_at?: string
          created_by?: string | null
          description?: string | null
          due_at?: string | null
          id?: string
          organization_id?: string
          priority?: Database["public"]["Enums"]["ticket_priority"]
          status?: Database["public"]["Enums"]["task_status"]
          title?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "tasks_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
        ]
      }
      team_members: {
        Row: {
          id: string
          team_id: string
          user_id: string
        }
        Insert: {
          id?: string
          team_id: string
          user_id: string
        }
        Update: {
          id?: string
          team_id?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "team_members_team_id_fkey"
            columns: ["team_id"]
            isOneToOne: false
            referencedRelation: "teams"
            referencedColumns: ["id"]
          },
        ]
      }
      teams: {
        Row: {
          created_at: string
          description: string | null
          id: string
          name: string
          organization_id: string
        }
        Insert: {
          created_at?: string
          description?: string | null
          id?: string
          name: string
          organization_id: string
        }
        Update: {
          created_at?: string
          description?: string | null
          id?: string
          name?: string
          organization_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "teams_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
        ]
      }
      ticket_comments: {
        Row: {
          author_user_id: string | null
          body: string
          created_at: string
          id: string
          is_internal: boolean
          organization_id: string
          ticket_id: string
          visibility: string
        }
        Insert: {
          author_user_id?: string | null
          body: string
          created_at?: string
          id?: string
          is_internal?: boolean
          organization_id: string
          ticket_id: string
          visibility?: string
        }
        Update: {
          author_user_id?: string | null
          body?: string
          created_at?: string
          id?: string
          is_internal?: boolean
          organization_id?: string
          ticket_id?: string
          visibility?: string
        }
        Relationships: [
          {
            foreignKeyName: "ticket_comments_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "ticket_comments_ticket_id_fkey"
            columns: ["ticket_id"]
            isOneToOne: false
            referencedRelation: "tickets"
            referencedColumns: ["id"]
          },
        ]
      }
      tickets: {
        Row: {
          assigned_team_id: string | null
          assigned_user_id: string | null
          company_id: string | null
          conversation_id: string | null
          created_at: string
          created_by: string | null
          customer_id: string | null
          description: string | null
          due_at: string | null
          id: string
          number: number
          organization_id: string
          priority: Database["public"]["Enums"]["ticket_priority"]
          status: Database["public"]["Enums"]["ticket_status"]
          title: string
          updated_at: string
        }
        Insert: {
          assigned_team_id?: string | null
          assigned_user_id?: string | null
          company_id?: string | null
          conversation_id?: string | null
          created_at?: string
          created_by?: string | null
          customer_id?: string | null
          description?: string | null
          due_at?: string | null
          id?: string
          number?: number
          organization_id: string
          priority?: Database["public"]["Enums"]["ticket_priority"]
          status?: Database["public"]["Enums"]["ticket_status"]
          title: string
          updated_at?: string
        }
        Update: {
          assigned_team_id?: string | null
          assigned_user_id?: string | null
          company_id?: string | null
          conversation_id?: string | null
          created_at?: string
          created_by?: string | null
          customer_id?: string | null
          description?: string | null
          due_at?: string | null
          id?: string
          number?: number
          organization_id?: string
          priority?: Database["public"]["Enums"]["ticket_priority"]
          status?: Database["public"]["Enums"]["ticket_status"]
          title?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "tickets_assigned_team_id_fkey"
            columns: ["assigned_team_id"]
            isOneToOne: false
            referencedRelation: "teams"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "tickets_company_id_fkey"
            columns: ["company_id"]
            isOneToOne: false
            referencedRelation: "companies"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "tickets_conversation_id_fkey"
            columns: ["conversation_id"]
            isOneToOne: false
            referencedRelation: "conversations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "tickets_customer_id_fkey"
            columns: ["customer_id"]
            isOneToOne: false
            referencedRelation: "customers"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "tickets_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
        ]
      }
      visitor_message_rate_limits: {
        Row: {
          bucket_kind: string
          count: number
          id: string
          organization_id: string
          visitor_session_id: string
          window_start: string
        }
        Insert: {
          bucket_kind: string
          count?: number
          id?: string
          organization_id: string
          visitor_session_id: string
          window_start: string
        }
        Update: {
          bucket_kind?: string
          count?: number
          id?: string
          organization_id?: string
          visitor_session_id?: string
          window_start?: string
        }
        Relationships: [
          {
            foreignKeyName: "visitor_message_rate_limits_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "visitor_message_rate_limits_visitor_session_id_fkey"
            columns: ["visitor_session_id"]
            isOneToOne: false
            referencedRelation: "visitor_sessions"
            referencedColumns: ["id"]
          },
        ]
      }
      visitor_sessions: {
        Row: {
          channel_account_id: string
          conversation_id: string | null
          created_at: string
          expires_at: string
          id: string
          last_used_at: string | null
          organization_id: string
          revoked_at: string | null
          token_hash: string
          visitor_id: string
        }
        Insert: {
          channel_account_id: string
          conversation_id?: string | null
          created_at?: string
          expires_at?: string
          id?: string
          last_used_at?: string | null
          organization_id: string
          revoked_at?: string | null
          token_hash: string
          visitor_id: string
        }
        Update: {
          channel_account_id?: string
          conversation_id?: string | null
          created_at?: string
          expires_at?: string
          id?: string
          last_used_at?: string | null
          organization_id?: string
          revoked_at?: string | null
          token_hash?: string
          visitor_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "visitor_sessions_channel_account_id_fkey"
            columns: ["channel_account_id"]
            isOneToOne: false
            referencedRelation: "channel_accounts"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "visitor_sessions_conversation_id_fkey"
            columns: ["conversation_id"]
            isOneToOne: false
            referencedRelation: "conversations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "visitor_sessions_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "visitor_sessions_visitor_id_fkey"
            columns: ["visitor_id"]
            isOneToOne: false
            referencedRelation: "chat_visitors"
            referencedColumns: ["id"]
          },
        ]
      }
      webhook_deliveries: {
        Row: {
          attempt_count: number
          claim_expires_at: string | null
          created_at: string
          dedupe_key: string | null
          delivered_at: string | null
          endpoint_id: string
          event_id: string | null
          event_type: string
          id: string
          is_test: boolean
          last_attempt_at: string | null
          last_duration_ms: number | null
          last_error: string | null
          last_http_status: number | null
          last_response_excerpt: string | null
          max_attempts: number
          next_attempt_at: string
          organization_id: string
          payload: Json
          status: Database["public"]["Enums"]["webhook_delivery_status"]
          updated_at: string
        }
        Insert: {
          attempt_count?: number
          claim_expires_at?: string | null
          created_at?: string
          dedupe_key?: string | null
          delivered_at?: string | null
          endpoint_id: string
          event_id?: string | null
          event_type: string
          id?: string
          is_test?: boolean
          last_attempt_at?: string | null
          last_duration_ms?: number | null
          last_error?: string | null
          last_http_status?: number | null
          last_response_excerpt?: string | null
          max_attempts?: number
          next_attempt_at?: string
          organization_id: string
          payload: Json
          status?: Database["public"]["Enums"]["webhook_delivery_status"]
          updated_at?: string
        }
        Update: {
          attempt_count?: number
          claim_expires_at?: string | null
          created_at?: string
          dedupe_key?: string | null
          delivered_at?: string | null
          endpoint_id?: string
          event_id?: string | null
          event_type?: string
          id?: string
          is_test?: boolean
          last_attempt_at?: string | null
          last_duration_ms?: number | null
          last_error?: string | null
          last_http_status?: number | null
          last_response_excerpt?: string | null
          max_attempts?: number
          next_attempt_at?: string
          organization_id?: string
          payload?: Json
          status?: Database["public"]["Enums"]["webhook_delivery_status"]
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "webhook_deliveries_endpoint_id_fkey"
            columns: ["endpoint_id"]
            isOneToOne: false
            referencedRelation: "webhook_endpoints"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "webhook_deliveries_event_id_fkey"
            columns: ["event_id"]
            isOneToOne: false
            referencedRelation: "event_outbox"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "webhook_deliveries_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
        ]
      }
      webhook_endpoint_secrets: {
        Row: {
          created_at: string
          endpoint_id: string
          expires_at: string | null
          id: string
          is_active: boolean
          key_version: number
          last4: string
          organization_id: string
          rotated_at: string | null
          secret_hash: string
          wrapped_secret: string | null
        }
        Insert: {
          created_at?: string
          endpoint_id: string
          expires_at?: string | null
          id?: string
          is_active?: boolean
          key_version?: number
          last4: string
          organization_id: string
          rotated_at?: string | null
          secret_hash: string
          wrapped_secret?: string | null
        }
        Update: {
          created_at?: string
          endpoint_id?: string
          expires_at?: string | null
          id?: string
          is_active?: boolean
          key_version?: number
          last4?: string
          organization_id?: string
          rotated_at?: string | null
          secret_hash?: string
          wrapped_secret?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "webhook_endpoint_secrets_endpoint_id_fkey"
            columns: ["endpoint_id"]
            isOneToOne: false
            referencedRelation: "webhook_endpoints"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "webhook_endpoint_secrets_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
        ]
      }
      webhook_endpoints: {
        Row: {
          consecutive_failures: number
          created_at: string
          created_by: string | null
          description: string | null
          health_state: Database["public"]["Enums"]["webhook_health_state"]
          id: string
          last_error: string | null
          last_failure_at: string | null
          last_success_at: string | null
          name: string
          organization_id: string
          status: Database["public"]["Enums"]["webhook_endpoint_status"]
          updated_at: string
          url: string
        }
        Insert: {
          consecutive_failures?: number
          created_at?: string
          created_by?: string | null
          description?: string | null
          health_state?: Database["public"]["Enums"]["webhook_health_state"]
          id?: string
          last_error?: string | null
          last_failure_at?: string | null
          last_success_at?: string | null
          name: string
          organization_id: string
          status?: Database["public"]["Enums"]["webhook_endpoint_status"]
          updated_at?: string
          url: string
        }
        Update: {
          consecutive_failures?: number
          created_at?: string
          created_by?: string | null
          description?: string | null
          health_state?: Database["public"]["Enums"]["webhook_health_state"]
          id?: string
          last_error?: string | null
          last_failure_at?: string | null
          last_success_at?: string | null
          name?: string
          organization_id?: string
          status?: Database["public"]["Enums"]["webhook_endpoint_status"]
          updated_at?: string
          url?: string
        }
        Relationships: [
          {
            foreignKeyName: "webhook_endpoints_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
        ]
      }
      webhook_subscriptions: {
        Row: {
          created_at: string
          endpoint_id: string
          event_type: string
          id: string
          organization_id: string
        }
        Insert: {
          created_at?: string
          endpoint_id: string
          event_type: string
          id?: string
          organization_id: string
        }
        Update: {
          created_at?: string
          endpoint_id?: string
          event_type?: string
          id?: string
          organization_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "webhook_subscriptions_endpoint_id_fkey"
            columns: ["endpoint_id"]
            isOneToOne: false
            referencedRelation: "webhook_endpoints"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "webhook_subscriptions_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
        ]
      }
      widget_signing_secrets: {
        Row: {
          channel_account_id: string
          created_at: string
          organization_id: string
          rotated_at: string | null
          rotated_from: string | null
          secret: string
        }
        Insert: {
          channel_account_id: string
          created_at?: string
          organization_id: string
          rotated_at?: string | null
          rotated_from?: string | null
          secret: string
        }
        Update: {
          channel_account_id?: string
          created_at?: string
          organization_id?: string
          rotated_at?: string | null
          rotated_from?: string | null
          secret?: string
        }
        Relationships: [
          {
            foreignKeyName: "widget_signing_secrets_channel_account_id_fkey"
            columns: ["channel_account_id"]
            isOneToOne: true
            referencedRelation: "channel_accounts"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "widget_signing_secrets_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
        ]
      }
    }
    Views: {
      [_ in never]: never
    }
    Functions: {
      api_key_active_count: { Args: { _org: string }; Returns: number }
      api_key_auth_failure_bump: {
        Args: { _bucket: string; _window_seconds?: number }
        Returns: number
      }
      api_key_auth_failures_prune: { Args: never; Returns: undefined }
      api_key_touch_last_used: { Args: { _id: string }; Returns: undefined }
      api_rate_limit_consume: {
        Args: {
          _api_key: string
          _kind: string
          _org: string
          _window_seconds?: number
        }
        Returns: number
      }
      api_rate_limits_prune: { Args: never; Returns: undefined }
      automation_event_claim: {
        Args: { _limit?: number }
        Returns: {
          attempt_count: number
          chain_depth: number
          claim_expires_at: string | null
          created_at: string
          entity_id: string | null
          entity_type: string
          event_id: string
          event_type: string
          id: string
          last_error: string | null
          next_attempt_at: string
          organization_id: string
          origin: string
          payload: Json
          processed_at: string | null
          status: string
        }[]
        SetofOptions: {
          from: "*"
          to: "automation_event_queue"
          isOneToOne: false
          isSetofReturn: true
        }
      }
      billing_current_period: {
        Args: { _org: string }
        Returns: {
          period_end: string
          period_start: string
        }[]
      }
      billing_effective_entitlement: {
        Args: { _feature: string; _org: string }
        Returns: {
          bool_value: boolean
          num_value: number
          plan_code: string
          source: string
          subscription_status: string
          value_type: string
        }[]
      }
      billing_effective_entitlement_internal: {
        Args: { _feature: string; _org: string }
        Returns: {
          bool_value: boolean
          num_value: number
          value_type: string
        }[]
      }
      billing_usage_current_period: {
        Args: { _metric: string; _org: string }
        Returns: number
      }
      can_manage_ai: { Args: { _org: string; _user: string }; Returns: boolean }
      create_organization: {
        Args: {
          _country?: string
          _industry?: string
          _name: string
          _onboarding?: Json
          _size?: string
          _timezone?: string
          _website?: string
        }
        Returns: string
      }
      emit_event: {
        Args: {
          _chain_depth?: number
          _dedupe_key?: string
          _entity_id: string
          _entity_type: string
          _event_type: string
          _org: string
          _origin?: string
          _origin_actor_id?: string
          _origin_automation_run_id?: string
          _payload?: Json
        }
        Returns: string
      }
      event_outbox_claim: {
        Args: { _limit?: number }
        Returns: {
          attempt_count: number
          chain_depth: number
          claim_expires_at: string | null
          created_at: string
          dedupe_key: string | null
          entity_id: string | null
          entity_type: string
          event_type: string
          id: string
          last_error: string | null
          next_attempt_at: string
          organization_id: string
          origin: string
          origin_actor_id: string | null
          origin_automation_run_id: string | null
          payload: Json
          processed_at: string | null
          status: string
        }[]
        SetofOptions: {
          from: "*"
          to: "event_outbox"
          isOneToOne: false
          isSetofReturn: true
        }
      }
      has_org_role: {
        Args: {
          _org: string
          _roles: Database["public"]["Enums"]["member_role"][]
          _user: string
        }
        Returns: boolean
      }
      is_org_member: { Args: { _org: string; _user: string }; Returns: boolean }
      match_knowledge_chunks: {
        Args: {
          _agent: string
          _embedding: string
          _limit?: number
          _org: string
        }
        Returns: {
          content: string
          id: string
          knowledge_article_id: string
          knowledge_source_id: string
          similarity: number
        }[]
      }
      my_org_ids: { Args: never; Returns: string[] }
      org_role: {
        Args: { _org: string; _user: string }
        Returns: Database["public"]["Enums"]["member_role"]
      }
      portal_rate_limit_consume: {
        Args: {
          _bucket_key: string
          _kind: string
          _org: string
          _window_seconds?: number
        }
        Returns: number
      }
      portal_resolve_public: {
        Args: { _slug: string }
        Returns: {
          ai_assistant_enabled: boolean
          ai_assistant_public: boolean
          allow_public_indexing: boolean
          brand_color: string
          conversations_enabled: boolean
          enabled: boolean
          kb_enabled: boolean
          logo_url: string
          new_request_enabled: boolean
          organization_id: string
          organization_name: string
          portal_name: string
          slug: string
          support_description: string
          support_email_display: string
          tickets_enabled: boolean
          welcome_message: string
        }[]
      }
      resolve_email_channel: {
        Args: { _address: string }
        Returns: {
          channel_account_id: string
          organization_id: string
        }[]
      }
      visitor_rate_limit_consume: {
        Args: {
          _kind: string
          _org: string
          _visitor_session: string
          _window_seconds?: number
        }
        Returns: number
      }
      webhook_deliveries_claim: {
        Args: { _limit?: number }
        Returns: {
          attempt_count: number
          claim_expires_at: string | null
          created_at: string
          dedupe_key: string | null
          delivered_at: string | null
          endpoint_id: string
          event_id: string | null
          event_type: string
          id: string
          is_test: boolean
          last_attempt_at: string | null
          last_duration_ms: number | null
          last_error: string | null
          last_http_status: number | null
          last_response_excerpt: string | null
          max_attempts: number
          next_attempt_at: string
          organization_id: string
          payload: Json
          status: Database["public"]["Enums"]["webhook_delivery_status"]
          updated_at: string
        }[]
        SetofOptions: {
          from: "*"
          to: "webhook_deliveries"
          isOneToOne: false
          isSetofReturn: true
        }
      }
      webhook_deliveries_recover_stale: {
        Args: { _older_than_seconds?: number }
        Returns: number
      }
      webhook_endpoint_record_result: {
        Args: { _endpoint: string; _error?: string; _success: boolean }
        Returns: undefined
      }
    }
    Enums: {
      ai_agent_status: "draft" | "active" | "paused" | "testing"
      ai_feedback_outcome:
        | "accepted"
        | "edited"
        | "discarded"
        | "human_takeover_after_response"
        | "escalated"
        | "resolved"
        | "reopened"
      ai_interaction_kind:
        | "copilot_reply"
        | "automatic_reply"
        | "summary"
        | "rewrite"
        | "translation"
        | "classification"
        | "playground"
        | "embedding"
        | "api_invoke"
      api_key_status: "active" | "revoked"
      automation_status: "draft" | "active" | "paused" | "archived"
      channel_account_status:
        | "draft"
        | "verification_required"
        | "active"
        | "needs_attention"
        | "disabled"
        | "disconnected"
      conversation_channel:
        | "email"
        | "chat"
        | "sms"
        | "social"
        | "api"
        | "portal"
        | "live_chat"
        | "customer_portal"
        | "whatsapp"
        | "instagram"
        | "messenger"
        | "voice"
      conversation_mode:
        | "human_only"
        | "copilot"
        | "ai_first"
        | "fully_automated"
      conversation_priority: "low" | "normal" | "high" | "urgent"
      conversation_status:
        | "open"
        | "pending"
        | "snoozed"
        | "resolved"
        | "closed"
      escalation_reason:
        | "human_requested"
        | "low_confidence"
        | "negative_sentiment"
        | "angry_sentiment"
        | "billing_keyword"
        | "refund_keyword"
        | "legal_keyword"
        | "security_keyword"
        | "vip_customer"
        | "max_messages"
        | "tag_match"
        | "high_priority"
        | "ai_failure"
        | "manual"
      knowledge_article_status: "draft" | "published" | "archived"
      knowledge_gap_status: "open" | "planned" | "resolved" | "ignored"
      knowledge_source_kind: "website" | "upload" | "manual" | "api"
      knowledge_source_status: "pending" | "crawling" | "ready" | "error"
      knowledge_visibility: "internal" | "public"
      member_role: "owner" | "admin" | "manager" | "agent" | "viewer"
      message_delivery_status:
        | "pending"
        | "queued"
        | "sent"
        | "delivered"
        | "failed"
        | "bounced"
        | "received"
      message_kind: "customer" | "agent" | "ai" | "note" | "system"
      quality_verdict:
        | "good"
        | "needs_improvement"
        | "incorrect"
        | "missing_knowledge"
        | "correct_escalation"
        | "unnecessary_escalation"
      task_status: "todo" | "in_progress" | "done"
      ticket_priority: "low" | "normal" | "high" | "urgent"
      ticket_status:
        | "open"
        | "in_progress"
        | "waiting_customer"
        | "waiting_internal"
        | "resolved"
        | "closed"
      webhook_delivery_status:
        | "pending"
        | "in_progress"
        | "succeeded"
        | "failed"
        | "dead"
      webhook_endpoint_status: "active" | "paused" | "disabled"
      webhook_health_state: "healthy" | "degraded" | "failing" | "disabled"
    }
    CompositeTypes: {
      [_ in never]: never
    }
  }
}

type DatabaseWithoutInternals = Omit<Database, "__InternalSupabase">

type DefaultSchema = DatabaseWithoutInternals[Extract<keyof Database, "public">]

export type Tables<
  DefaultSchemaTableNameOrOptions extends
    | keyof (DefaultSchema["Tables"] & DefaultSchema["Views"])
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
        DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
      DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])[TableName] extends {
      Row: infer R
    }
    ? R
    : never
  : DefaultSchemaTableNameOrOptions extends keyof (DefaultSchema["Tables"] &
        DefaultSchema["Views"])
    ? (DefaultSchema["Tables"] &
        DefaultSchema["Views"])[DefaultSchemaTableNameOrOptions] extends {
        Row: infer R
      }
      ? R
      : never
    : never

export type TablesInsert<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Insert: infer I
    }
    ? I
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Insert: infer I
      }
      ? I
      : never
    : never

export type TablesUpdate<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Update: infer U
    }
    ? U
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Update: infer U
      }
      ? U
      : never
    : never

export type Enums<
  DefaultSchemaEnumNameOrOptions extends
    | keyof DefaultSchema["Enums"]
    | { schema: keyof DatabaseWithoutInternals },
  EnumName extends (DefaultSchemaEnumNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"]
    : never) = never,
> = DefaultSchemaEnumNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"][EnumName]
  : DefaultSchemaEnumNameOrOptions extends keyof DefaultSchema["Enums"]
    ? DefaultSchema["Enums"][DefaultSchemaEnumNameOrOptions]
    : never

export type CompositeTypes<
  PublicCompositeTypeNameOrOptions extends
    | keyof DefaultSchema["CompositeTypes"]
    | { schema: keyof DatabaseWithoutInternals },
  CompositeTypeName extends (PublicCompositeTypeNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"]
    : never) = never,
> = PublicCompositeTypeNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"][CompositeTypeName]
  : PublicCompositeTypeNameOrOptions extends keyof DefaultSchema["CompositeTypes"]
    ? DefaultSchema["CompositeTypes"][PublicCompositeTypeNameOrOptions]
    : never

export const Constants = {
  public: {
    Enums: {
      ai_agent_status: ["draft", "active", "paused", "testing"],
      ai_feedback_outcome: [
        "accepted",
        "edited",
        "discarded",
        "human_takeover_after_response",
        "escalated",
        "resolved",
        "reopened",
      ],
      ai_interaction_kind: [
        "copilot_reply",
        "automatic_reply",
        "summary",
        "rewrite",
        "translation",
        "classification",
        "playground",
        "embedding",
        "api_invoke",
      ],
      api_key_status: ["active", "revoked"],
      automation_status: ["draft", "active", "paused", "archived"],
      channel_account_status: [
        "draft",
        "verification_required",
        "active",
        "needs_attention",
        "disabled",
        "disconnected",
      ],
      conversation_channel: [
        "email",
        "chat",
        "sms",
        "social",
        "api",
        "portal",
        "live_chat",
        "customer_portal",
        "whatsapp",
        "instagram",
        "messenger",
        "voice",
      ],
      conversation_mode: [
        "human_only",
        "copilot",
        "ai_first",
        "fully_automated",
      ],
      conversation_priority: ["low", "normal", "high", "urgent"],
      conversation_status: ["open", "pending", "snoozed", "resolved", "closed"],
      escalation_reason: [
        "human_requested",
        "low_confidence",
        "negative_sentiment",
        "angry_sentiment",
        "billing_keyword",
        "refund_keyword",
        "legal_keyword",
        "security_keyword",
        "vip_customer",
        "max_messages",
        "tag_match",
        "high_priority",
        "ai_failure",
        "manual",
      ],
      knowledge_article_status: ["draft", "published", "archived"],
      knowledge_gap_status: ["open", "planned", "resolved", "ignored"],
      knowledge_source_kind: ["website", "upload", "manual", "api"],
      knowledge_source_status: ["pending", "crawling", "ready", "error"],
      knowledge_visibility: ["internal", "public"],
      member_role: ["owner", "admin", "manager", "agent", "viewer"],
      message_delivery_status: [
        "pending",
        "queued",
        "sent",
        "delivered",
        "failed",
        "bounced",
        "received",
      ],
      message_kind: ["customer", "agent", "ai", "note", "system"],
      quality_verdict: [
        "good",
        "needs_improvement",
        "incorrect",
        "missing_knowledge",
        "correct_escalation",
        "unnecessary_escalation",
      ],
      task_status: ["todo", "in_progress", "done"],
      ticket_priority: ["low", "normal", "high", "urgent"],
      ticket_status: [
        "open",
        "in_progress",
        "waiting_customer",
        "waiting_internal",
        "resolved",
        "closed",
      ],
      webhook_delivery_status: [
        "pending",
        "in_progress",
        "succeeded",
        "failed",
        "dead",
      ],
      webhook_endpoint_status: ["active", "paused", "disabled"],
      webhook_health_state: ["healthy", "degraded", "failing", "disabled"],
    },
  },
} as const
