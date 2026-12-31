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
      admin_audit_log: {
        Row: {
          action: string
          admin_user_id: string
          created_at: string
          details: Json | null
          id: string
          success: boolean
          target_identifier: string | null
          target_user_id: string | null
        }
        Insert: {
          action: string
          admin_user_id: string
          created_at?: string
          details?: Json | null
          id?: string
          success?: boolean
          target_identifier?: string | null
          target_user_id?: string | null
        }
        Update: {
          action?: string
          admin_user_id?: string
          created_at?: string
          details?: Json | null
          id?: string
          success?: boolean
          target_identifier?: string | null
          target_user_id?: string | null
        }
        Relationships: []
      }
      archived_records: {
        Row: {
          archived_at: string
          archived_by: string | null
          id: string
          record_data: Json
          record_id: string
          table_name: string
        }
        Insert: {
          archived_at?: string
          archived_by?: string | null
          id?: string
          record_data: Json
          record_id: string
          table_name: string
        }
        Update: {
          archived_at?: string
          archived_by?: string | null
          id?: string
          record_data?: Json
          record_id?: string
          table_name?: string
        }
        Relationships: []
      }
      billing_charges: {
        Row: {
          amount: number
          applied_at: string | null
          created_at: string
          deal_number: number | null
          document_number: number | null
          document_url: string | null
          error: string | null
          external_uniq_id: string | null
          id: string
          low_profile_id: string | null
          meta: Json | null
          paid_at: string | null
          plan_id: string | null
          purpose: string
          refunded_at: string | null
          response_code: number | null
          status: Database["public"]["Enums"]["payment_order_status"]
          task_id: string | null
          user_id: string
        }
        Insert: {
          amount: number
          applied_at?: string | null
          created_at?: string
          deal_number?: number | null
          document_number?: number | null
          document_url?: string | null
          error?: string | null
          external_uniq_id?: string | null
          id?: string
          low_profile_id?: string | null
          meta?: Json | null
          paid_at?: string | null
          plan_id?: string | null
          purpose: string
          refunded_at?: string | null
          response_code?: number | null
          status?: Database["public"]["Enums"]["payment_order_status"]
          task_id?: string | null
          user_id: string
        }
        Update: {
          amount?: number
          applied_at?: string | null
          created_at?: string
          deal_number?: number | null
          document_number?: number | null
          document_url?: string | null
          error?: string | null
          external_uniq_id?: string | null
          id?: string
          low_profile_id?: string | null
          meta?: Json | null
          paid_at?: string | null
          plan_id?: string | null
          purpose?: string
          refunded_at?: string | null
          response_code?: number | null
          status?: Database["public"]["Enums"]["payment_order_status"]
          task_id?: string | null
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "billing_charges_plan_id_fkey"
            columns: ["plan_id"]
            isOneToOne: false
            referencedRelation: "billing_plans"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "billing_charges_task_id_fkey"
            columns: ["task_id"]
            isOneToOne: false
            referencedRelation: "tasks"
            referencedColumns: ["id"]
          },
        ]
      }
      billing_plan_price_history: {
        Row: {
          changed_at: string
          changed_by: string | null
          id: number
          new_amount: number
          old_amount: number
          plan_id: string
          source: string
        }
        Insert: {
          changed_at?: string
          changed_by?: string | null
          id?: never
          new_amount: number
          old_amount: number
          plan_id: string
          source: string
        }
        Update: {
          changed_at?: string
          changed_by?: string | null
          id?: never
          new_amount?: number
          old_amount?: number
          plan_id?: string
          source?: string
        }
        Relationships: [
          {
            foreignKeyName: "billing_plan_price_history_plan_id_fkey"
            columns: ["plan_id"]
            isOneToOne: false
            referencedRelation: "billing_plans"
            referencedColumns: ["id"]
          },
        ]
      }
      billing_plans: {
        Row: {
          active: boolean
          amount: number
          early_reminder_days: number | null
          id: string
          name: string
          period_months: number
          price_signature: string | null
          renewal_reminder_days: number
          updated_at: string
          updated_by: string | null
        }
        Insert: {
          active?: boolean
          amount: number
          early_reminder_days?: number | null
          id: string
          name: string
          period_months: number
          price_signature?: string | null
          renewal_reminder_days: number
          updated_at?: string
          updated_by?: string | null
        }
        Update: {
          active?: boolean
          amount?: number
          early_reminder_days?: number | null
          id?: string
          name?: string
          period_months?: number
          price_signature?: string | null
          renewal_reminder_days?: number
          updated_at?: string
          updated_by?: string | null
        }
        Relationships: []
      }
      billing_settings: {
        Row: {
          key: string
          updated_at: string
          value: string
        }
        Insert: {
          key: string
          updated_at?: string
          value: string
        }
        Update: {
          key?: string
          updated_at?: string
          value?: string
        }
        Relationships: []
      }
      billing_user_state: {
        Row: {
          created_at: string
          first_task_id: string | null
          free_month_used_at: string | null
          free_task_used_at: string | null
          refund_14d_used_at: string | null
          updated_at: string
          user_id: string
        }
        Insert: {
          created_at?: string
          first_task_id?: string | null
          free_month_used_at?: string | null
          free_task_used_at?: string | null
          refund_14d_used_at?: string | null
          updated_at?: string
          user_id: string
        }
        Update: {
          created_at?: string
          first_task_id?: string | null
          free_month_used_at?: string | null
          free_task_used_at?: string | null
          refund_14d_used_at?: string | null
          updated_at?: string
          user_id?: string
        }
        Relationships: []
      }
      conversations: {
        Row: {
          created_at: string
          id: string
          participant_1: string
          participant_2: string
          task_id: string | null
          updated_at: string
        }
        Insert: {
          created_at?: string
          id?: string
          participant_1: string
          participant_2: string
          task_id?: string | null
          updated_at?: string
        }
        Update: {
          created_at?: string
          id?: string
          participant_1?: string
          participant_2?: string
          task_id?: string | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "conversations_task_id_fkey"
            columns: ["task_id"]
            isOneToOne: false
            referencedRelation: "tasks"
            referencedColumns: ["id"]
          },
        ]
      }
      family_link_attempts: {
        Row: {
          attempted_at: string
          id: number
          parent_user_id: string
          success: boolean
        }
        Insert: {
          attempted_at?: string
          id?: never
          parent_user_id: string
          success?: boolean
        }
        Update: {
          attempted_at?: string
          id?: never
          parent_user_id?: string
          success?: boolean
        }
        Relationships: []
      }
      family_link_codes: {
        Row: {
          child_user_id: string
          code_hash: string
          created_at: string
          expires_at: string
          id: string
          used_at: string | null
        }
        Insert: {
          child_user_id: string
          code_hash: string
          created_at?: string
          expires_at: string
          id?: string
          used_at?: string | null
        }
        Update: {
          child_user_id?: string
          code_hash?: string
          created_at?: string
          expires_at?: string
          id?: string
          used_at?: string | null
        }
        Relationships: []
      }
      messages: {
        Row: {
          notify_after_screening: boolean
          screening: string
          screening_reason: string | null
          attachment_duration: number | null
          attachment_thumbhash: string | null
          attachment_path: string | null
          attachment_type: string | null
          content: string
          conversation_id: string
          created_at: string
          id: string
          read: boolean
          sender_id: string
        }
        Insert: {
          notify_after_screening?: boolean
          screening?: string
          screening_reason?: string | null
          attachment_duration?: number | null
          attachment_thumbhash?: string | null
          attachment_path?: string | null
          attachment_type?: string | null
          content?: string
          conversation_id: string
          created_at?: string
          id?: string
          read?: boolean
          sender_id: string
        }
        Update: {
          notify_after_screening?: boolean
          screening?: string
          screening_reason?: string | null
          attachment_duration?: number | null
          attachment_thumbhash?: string | null
          attachment_path?: string | null
          attachment_type?: string | null
          content?: string
          conversation_id?: string
          created_at?: string
          id?: string
          read?: boolean
          sender_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "messages_conversation_id_fkey"
            columns: ["conversation_id"]
            isOneToOne: false
            referencedRelation: "conversations"
            referencedColumns: ["id"]
          },
        ]
      }
      notification_deliveries: {
        Row: {
          channel: Database["public"]["Enums"]["notification_channel"]
          created_at: string
          error: string | null
          id: string
          notification_id: string
          status: Database["public"]["Enums"]["delivery_status"]
          user_id: string
        }
        Insert: {
          channel: Database["public"]["Enums"]["notification_channel"]
          created_at?: string
          error?: string | null
          id?: string
          notification_id: string
          status: Database["public"]["Enums"]["delivery_status"]
          user_id: string
        }
        Update: {
          channel?: Database["public"]["Enums"]["notification_channel"]
          created_at?: string
          error?: string | null
          id?: string
          notification_id?: string
          status?: Database["public"]["Enums"]["delivery_status"]
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "notification_deliveries_notification_id_fkey"
            columns: ["notification_id"]
            isOneToOne: false
            referencedRelation: "notifications"
            referencedColumns: ["id"]
          },
        ]
      }
      notification_preferences: {
        Row: {
          email_enabled: boolean
          event_type: Database["public"]["Enums"]["notification_event"]
          id: string
          push_enabled: boolean
          updated_at: string
          user_id: string
        }
        Insert: {
          email_enabled?: boolean
          event_type: Database["public"]["Enums"]["notification_event"]
          id?: string
          push_enabled?: boolean
          updated_at?: string
          user_id: string
        }
        Update: {
          email_enabled?: boolean
          event_type?: Database["public"]["Enums"]["notification_event"]
          id?: string
          push_enabled?: boolean
          updated_at?: string
          user_id?: string
        }
        Relationships: []
      }
      notification_settings: {
        Row: {
          digest_hour: number
          quiet_hours_enabled: boolean
          quiet_hours_end: number
          quiet_hours_start: number
          updated_at: string
          user_id: string
        }
        Insert: {
          digest_hour?: number
          quiet_hours_enabled?: boolean
          quiet_hours_end?: number
          quiet_hours_start?: number
          updated_at?: string
          user_id: string
        }
        Update: {
          digest_hour?: number
          quiet_hours_enabled?: boolean
          quiet_hours_end?: number
          quiet_hours_start?: number
          updated_at?: string
          user_id?: string
        }
        Relationships: []
      }
      notifications: {
        Row: {
          created_at: string
          data: Json
          event_type: Database["public"]["Enums"]["notification_event"]
          id: string
          link: string | null
          read_at: string | null
          user_id: string
        }
        Insert: {
          created_at?: string
          data?: Json
          event_type: Database["public"]["Enums"]["notification_event"]
          id?: string
          link?: string | null
          read_at?: string | null
          user_id: string
        }
        Update: {
          created_at?: string
          data?: Json
          event_type?: Database["public"]["Enums"]["notification_event"]
          id?: string
          link?: string | null
          read_at?: string | null
          user_id?: string
        }
        Relationships: []
      }
      parent_contact_requests: {
        Row: {
          child_user_id: string
          email: string
          id: string
          requested_at: string
        }
        Insert: {
          child_user_id: string
          email: string
          id?: string
          requested_at?: string
        }
        Update: {
          child_user_id?: string
          email?: string
          id?: string
          requested_at?: string
        }
        Relationships: []
      }
      parent_contacts: {
        Row: {
          child_user_id: string
          created_at: string
          email: string
          id: string
          last_notified_at: string | null
          notify_accepted: boolean
          notify_cancelled: boolean
          notify_completed: boolean
          notify_digest: boolean
          notify_signin: boolean
          view_token: string
        }
        Insert: {
          child_user_id: string
          created_at?: string
          email: string
          id?: string
          last_notified_at?: string | null
          notify_accepted?: boolean
          notify_cancelled?: boolean
          notify_completed?: boolean
          notify_digest?: boolean
          notify_signin?: boolean
          view_token?: string
        }
        Update: {
          child_user_id?: string
          created_at?: string
          email?: string
          id?: string
          last_notified_at?: string | null
          notify_accepted?: boolean
          notify_cancelled?: boolean
          notify_completed?: boolean
          notify_digest?: boolean
          notify_signin?: boolean
          view_token?: string
        }
        Relationships: []
      }
      parent_links: {
        Row: {
          child_user_id: string
          created_at: string
          id: string
          parent_user_id: string
        }
        Insert: {
          child_user_id: string
          created_at?: string
          id?: string
          parent_user_id: string
        }
        Update: {
          child_user_id?: string
          created_at?: string
          id?: string
          parent_user_id?: string
        }
        Relationships: []
      }
      payment_events: {
        Row: {
          created_at: string
          id: string
          low_profile_id: string | null
          order_id: string | null
          outcome: string | null
          payload: Json | null
          source: string
        }
        Insert: {
          created_at?: string
          id?: string
          low_profile_id?: string | null
          order_id?: string | null
          outcome?: string | null
          payload?: Json | null
          source: string
        }
        Update: {
          created_at?: string
          id?: string
          low_profile_id?: string | null
          order_id?: string | null
          outcome?: string | null
          payload?: Json | null
          source?: string
        }
        Relationships: []
      }
      payment_methods: {
        Row: {
          card_expiry: string | null
          card_last4: string | null
          token: string
          updated_at: string
          user_id: string
        }
        Insert: {
          card_expiry?: string | null
          card_last4?: string | null
          token: string
          updated_at?: string
          user_id: string
        }
        Update: {
          card_expiry?: string | null
          card_last4?: string | null
          token?: string
          updated_at?: string
          user_id?: string
        }
        Relationships: []
      }
      payment_orders: {
        Row: {
          amount: number
          applied_at: string | null
          created_at: string
          deal_number: number | null
          document_number: number | null
          document_url: string | null
          error: string | null
          external_uniq_id: string | null
          for_period_end: string | null
          id: string
          kind: Database["public"]["Enums"]["payment_order_kind"]
          low_profile_id: string | null
          paid_at: string | null
          plan_id: string
          refunded_at: string | null
          response_code: number | null
          status: Database["public"]["Enums"]["payment_order_status"]
          user_id: string
        }
        Insert: {
          amount: number
          applied_at?: string | null
          created_at?: string
          deal_number?: number | null
          document_number?: number | null
          document_url?: string | null
          error?: string | null
          external_uniq_id?: string | null
          for_period_end?: string | null
          id?: string
          kind: Database["public"]["Enums"]["payment_order_kind"]
          low_profile_id?: string | null
          paid_at?: string | null
          plan_id: string
          refunded_at?: string | null
          response_code?: number | null
          status?: Database["public"]["Enums"]["payment_order_status"]
          user_id: string
        }
        Update: {
          amount?: number
          applied_at?: string | null
          created_at?: string
          deal_number?: number | null
          document_number?: number | null
          document_url?: string | null
          error?: string | null
          external_uniq_id?: string | null
          for_period_end?: string | null
          id?: string
          kind?: Database["public"]["Enums"]["payment_order_kind"]
          low_profile_id?: string | null
          paid_at?: string | null
          plan_id?: string
          refunded_at?: string | null
          response_code?: number | null
          status?: Database["public"]["Enums"]["payment_order_status"]
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "payment_orders_plan_id_fkey"
            columns: ["plan_id"]
            isOneToOne: false
            referencedRelation: "billing_plans"
            referencedColumns: ["id"]
          },
        ]
      }
      profiles: {
        Row: {
          address: string | null
          age: number | null
          avatar_url: string | null
          block_reason: string | null
          blocked_until: string | null
          created_at: string
          first_name: string
          gender: Database["public"]["Enums"]["gender"]
          id: string
          last_active_at: string | null
          last_name: string
          latitude: number | null
          longitude: number | null
          marketing_consent: boolean
          phone: string | null
          updated_at: string
          user_id: string
        }
        Insert: {
          address?: string | null
          age?: number | null
          avatar_url?: string | null
          block_reason?: string | null
          blocked_until?: string | null
          created_at?: string
          first_name?: string
          gender?: Database["public"]["Enums"]["gender"]
          id?: string
          last_active_at?: string | null
          last_name?: string
          latitude?: number | null
          longitude?: number | null
          marketing_consent?: boolean
          phone?: string | null
          updated_at?: string
          user_id: string
        }
        Update: {
          address?: string | null
          age?: number | null
          avatar_url?: string | null
          block_reason?: string | null
          blocked_until?: string | null
          created_at?: string
          first_name?: string
          gender?: Database["public"]["Enums"]["gender"]
          id?: string
          last_active_at?: string | null
          last_name?: string
          latitude?: number | null
          longitude?: number | null
          marketing_consent?: boolean
          phone?: string | null
          updated_at?: string
          user_id?: string
        }
        Relationships: []
      }
      push_subscriptions: {
        Row: {
          auth: string
          created_at: string
          endpoint: string
          id: string
          last_seen_at: string
          p256dh: string
          user_agent: string | null
          user_id: string
        }
        Insert: {
          auth: string
          created_at?: string
          endpoint: string
          id?: string
          last_seen_at?: string
          p256dh: string
          user_agent?: string | null
          user_id: string
        }
        Update: {
          auth?: string
          created_at?: string
          endpoint?: string
          id?: string
          last_seen_at?: string
          p256dh?: string
          user_agent?: string | null
          user_id?: string
        }
        Relationships: []
      }
      pwa_install_prompt_preferences: {
        Row: {
          created_at: string
          dismiss_count: number
          installed_at: string | null
          next_prompt_at: string | null
          permanently_dismissed: boolean
          updated_at: string
          user_id: string
        }
        Insert: {
          created_at?: string
          dismiss_count?: number
          installed_at?: string | null
          next_prompt_at?: string | null
          permanently_dismissed?: boolean
          updated_at?: string
          user_id: string
        }
        Update: {
          created_at?: string
          dismiss_count?: number
          installed_at?: string | null
          next_prompt_at?: string | null
          permanently_dismissed?: boolean
          updated_at?: string
          user_id?: string
        }
        Relationships: []
      }
      review_responses: {
        Row: { screening: string; screening_reason: string | null; id: string; review_id: string; respondent_id: string; body: string; status: Database["public"]["Enums"]["review_status"]; created_at: string; updated_at: string }
        Insert: { id?: string; review_id: string; respondent_id: string; body: string; status?: Database["public"]["Enums"]["review_status"]; created_at?: string; updated_at?: string }
        Update: { body?: string; status?: Database["public"]["Enums"]["review_status"]; updated_at?: string }
        Relationships: []
      }
      review_appeals: {
        Row: { id: string; review_id: string; author_id: string; reason: string; status: string; decision: string | null; decision_note: string | null; created_at: string; resolved_at: string | null }
        Insert: { review_id: string; author_id: string; reason: string }
        Update: { status?: string; decision?: string | null; decision_note?: string | null }
        Relationships: []
      }
      review_reports: {
        Row: { id: string; review_id: string; reporter_id: string; reason: string; details: string | null; status: string; decision: string | null; decision_note: string | null; appealed_at: string | null; created_at: string; resolved_at: string | null }
        Insert: { review_id: string; reporter_id: string; reason: string; details?: string | null }
        Update: { status?: string; decision?: string | null; decision_note?: string | null }
        Relationships: []
      }
      reviews: {
        Row: {
          body: string | null
          screening: string
          screening_reason: string | null
          tags: string[]
          rejection_reason: string | null
          blind_until: string | null
          published_at: string | null
          created_at: string
          id: string
          rating: number
          reviewee_id: string
          reviewee_role: string
          reviewer_id: string
          status: Database["public"]["Enums"]["review_status"]
          task_id: string
          updated_at: string
        }
        Insert: {
          body?: string | null
          screening?: string
          screening_reason?: string | null
          tags?: string[]
          rejection_reason?: string | null
          blind_until?: string | null
          published_at?: string | null
          created_at?: string
          id?: string
          rating: number
          reviewee_id: string
          reviewee_role?: string
          reviewer_id: string
          status?: Database["public"]["Enums"]["review_status"]
          task_id: string
          updated_at?: string
        }
        Update: {
          body?: string | null
          screening?: string
          screening_reason?: string | null
          tags?: string[]
          rejection_reason?: string | null
          blind_until?: string | null
          published_at?: string | null
          created_at?: string
          id?: string
          rating?: number
          reviewee_id?: string
          reviewee_role?: string
          reviewer_id?: string
          status?: Database["public"]["Enums"]["review_status"]
          task_id?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "reviews_task_id_fkey"
            columns: ["task_id"]
            isOneToOne: false
            referencedRelation: "tasks"
            referencedColumns: ["id"]
          },
        ]
      }
      subscriptions: {
        Row: {
          cancel_at_period_end: boolean
          canceled_at: string | null
          card_expiry: string | null
          card_last4: string | null
          created_at: string
          current_period_end: string
          current_period_start: string
          first_paid_at: string | null
          id: string
          is_trial: boolean
          next_attempt_at: string | null
          pending_plan_id: string | null
          plan_id: string
          reminder_for_period_end: string | null
          renewal_attempts: number
          status: Database["public"]["Enums"]["subscription_status"]
          updated_at: string
          user_id: string
        }
        Insert: {
          cancel_at_period_end?: boolean
          canceled_at?: string | null
          card_expiry?: string | null
          card_last4?: string | null
          created_at?: string
          current_period_end: string
          current_period_start: string
          first_paid_at?: string | null
          id?: string
          is_trial?: boolean
          next_attempt_at?: string | null
          pending_plan_id?: string | null
          plan_id: string
          reminder_for_period_end?: string | null
          renewal_attempts?: number
          status: Database["public"]["Enums"]["subscription_status"]
          updated_at?: string
          user_id: string
        }
        Update: {
          cancel_at_period_end?: boolean
          canceled_at?: string | null
          card_expiry?: string | null
          card_last4?: string | null
          created_at?: string
          current_period_end?: string
          current_period_start?: string
          first_paid_at?: string | null
          id?: string
          is_trial?: boolean
          next_attempt_at?: string | null
          pending_plan_id?: string | null
          plan_id?: string
          reminder_for_period_end?: string | null
          renewal_attempts?: number
          status?: Database["public"]["Enums"]["subscription_status"]
          updated_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "subscriptions_pending_plan_id_fkey"
            columns: ["pending_plan_id"]
            isOneToOne: false
            referencedRelation: "billing_plans"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "subscriptions_plan_id_fkey"
            columns: ["plan_id"]
            isOneToOne: false
            referencedRelation: "billing_plans"
            referencedColumns: ["id"]
          },
        ]
      }
      task_applications: {
        Row: {
          applicant_id: string
          archived_at: string | null
          created_at: string
          id: string
          message: string | null
          status: Database["public"]["Enums"]["application_status"]
          task_id: string
          updated_at: string
        }
        Insert: {
          applicant_id: string
          archived_at?: string | null
          created_at?: string
          id?: string
          message?: string | null
          status?: Database["public"]["Enums"]["application_status"]
          task_id: string
          updated_at?: string
        }
        Update: {
          applicant_id?: string
          archived_at?: string | null
          created_at?: string
          id?: string
          message?: string | null
          status?: Database["public"]["Enums"]["application_status"]
          task_id?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "task_applications_task_id_fkey"
            columns: ["task_id"]
            isOneToOne: false
            referencedRelation: "tasks"
            referencedColumns: ["id"]
          },
        ]
      }
      saved_tasks: {
        Row: {
          created_at: string
          task_id: string
          user_id: string
        }
        Insert: {
          created_at?: string
          task_id: string
          user_id?: string
        }
        Update: {
          created_at?: string
          task_id?: string
          user_id?: string
        }
        Relationships: []
      }
      task_drafts: {
        Row: {
          created_at: string
          current_step: number
          form_data: Json
          id: string
          updated_at: string
          user_id: string
        }
        Insert: {
          created_at?: string
          current_step?: number
          form_data?: Json
          id?: string
          updated_at?: string
          user_id: string
        }
        Update: {
          created_at?: string
          current_step?: number
          form_data?: Json
          id?: string
          updated_at?: string
          user_id?: string
        }
        Relationships: []
      }
      task_views: {
        Row: {
          created_at: string
          id: string
          task_id: string
          viewer_id: string
        }
        Insert: {
          created_at?: string
          id?: string
          task_id: string
          viewer_id: string
        }
        Update: {
          created_at?: string
          id?: string
          task_id?: string
          viewer_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "task_views_task_id_fkey"
            columns: ["task_id"]
            isOneToOne: false
            referencedRelation: "tasks"
            referencedColumns: ["id"]
          },
        ]
      }
      tasks: {
        Row: {
          accepted_count: number
          archived_at: string | null
          category: Database["public"]["Enums"]["task_category"]
          charged_at: string | null
          client_request_id: string | null
          created_at: string
          creator_id: string
          duration_hours: number | null
          expiry_hours: number
          full_desc: string | null
          hidden_at: string | null
          id: string
          image_url: string | null
          payment_mode: string
          insurance: boolean
          latitude: number | null
          location: string | null
          longitude: number | null
          name: string
          notes: string | null
          payment: number
          payment_due: number
          payment_reminded_at: string | null
          payment_type: Database["public"]["Enums"]["payment_type"]
          pending_payment_since: string | null
          publish_state: Database["public"]["Enums"]["task_publish_state"]
          review_note: string | null
          review_window_started_at: string | null
          screened_at: string | null
          screening: string
          screening_reason: string | null
          reviewed_at: string | null
          reviewed_by: string | null
          scheduled_date: string | null
          scheduled_time: string | null
          short_desc: string
          status: Database["public"]["Enums"]["task_status"]
          updated_at: string
          uses_free_slot: boolean
          views_count: number
          tags: string[]
          workers_needed: number
        }
        Insert: {
          accepted_count?: number
          archived_at?: string | null
          category?: Database["public"]["Enums"]["task_category"]
          charged_at?: string | null
          client_request_id?: string | null
          created_at?: string
          creator_id: string
          duration_hours?: number | null
          expiry_hours?: number
          full_desc?: string | null
          hidden_at?: string | null
          id?: string
          image_url?: string | null
          payment_mode?: string
          insurance?: boolean
          latitude?: number | null
          location?: string | null
          longitude?: number | null
          name: string
          notes?: string | null
          payment?: number
          payment_due?: number
          payment_reminded_at?: string | null
          payment_type?: Database["public"]["Enums"]["payment_type"]
          pending_payment_since?: string | null
          publish_state?: Database["public"]["Enums"]["task_publish_state"]
          review_note?: string | null
          review_window_started_at?: string | null
          screened_at?: string | null
          screening?: string
          screening_reason?: string | null
          reviewed_at?: string | null
          reviewed_by?: string | null
          scheduled_date?: string | null
          scheduled_time?: string | null
          short_desc: string
          status?: Database["public"]["Enums"]["task_status"]
          updated_at?: string
          uses_free_slot?: boolean
          views_count?: number
          tags?: string[]
          workers_needed?: number
        }
        Update: {
          accepted_count?: number
          archived_at?: string | null
          category?: Database["public"]["Enums"]["task_category"]
          charged_at?: string | null
          client_request_id?: string | null
          created_at?: string
          creator_id?: string
          duration_hours?: number | null
          expiry_hours?: number
          full_desc?: string | null
          hidden_at?: string | null
          id?: string
          image_url?: string | null
          payment_mode?: string
          insurance?: boolean
          latitude?: number | null
          location?: string | null
          longitude?: number | null
          name?: string
          notes?: string | null
          payment?: number
          payment_due?: number
          payment_reminded_at?: string | null
          payment_type?: Database["public"]["Enums"]["payment_type"]
          pending_payment_since?: string | null
          publish_state?: Database["public"]["Enums"]["task_publish_state"]
          review_note?: string | null
          review_window_started_at?: string | null
          screened_at?: string | null
          screening?: string
          screening_reason?: string | null
          reviewed_at?: string | null
          reviewed_by?: string | null
          scheduled_date?: string | null
          scheduled_time?: string | null
          short_desc?: string
          status?: Database["public"]["Enums"]["task_status"]
          updated_at?: string
          uses_free_slot?: boolean
          views_count?: number
          tags?: string[]
          workers_needed?: number
        }
        Relationships: []
      }
      user_activity_log: {
        Row: {
          action: string
          created_at: string
          details: Json | null
          entity_id: string | null
          entity_type: string | null
          id: string
          user_id: string
        }
        Insert: {
          action: string
          created_at?: string
          details?: Json | null
          entity_id?: string | null
          entity_type?: string | null
          id?: string
          user_id: string
        }
        Update: {
          action?: string
          created_at?: string
          details?: Json | null
          entity_id?: string | null
          entity_type?: string | null
          id?: string
          user_id?: string
        }
        Relationships: []
      }
      user_roles: {
        Row: {
          id: string
          role: Database["public"]["Enums"]["app_role"]
          user_id: string
        }
        Insert: {
          id?: string
          role: Database["public"]["Enums"]["app_role"]
          user_id: string
        }
        Update: {
          id?: string
          role?: Database["public"]["Enums"]["app_role"]
          user_id?: string
        }
        Relationships: []
      }
    }
    Views: {
      user_role_ratings: {
        Row: { avg_rating: number | null; review_count: number | null; reviewee_role: string | null; user_id: string | null }
        Relationships: []
      }
      user_avg_ratings: {
        Row: {
          avg_rating: number | null
          review_count: number | null
          user_id: string | null
        }
        Relationships: []
      }
    }
    Functions: {
      get_role_age_limits: { Args: Record<PropertyKey, never>; Returns: { role: "bee" | "tasker"; min_age: number; max_age: number | null }[] }
      save_role_age_limit: { Args: { target: "bee" | "tasker"; minimum: number; maximum: number | null }; Returns: undefined }
      admin_guardian_policy: { Args: Record<PropertyKey, never>; Returns: { required_under: number; terms: string | null; version: number } }
      save_guardian_policy: { Args: { threshold: number; consent_terms: string }; Returns: undefined }
      declare_adult: { Args: Record<PropertyKey, never>; Returns: undefined }
      my_guardian_status: { Args: Record<PropertyKey, never>; Returns: { can_participate: boolean; bee_eligible: boolean; has_birth_date: boolean; tasker_age_known: boolean; eligible: boolean; required: boolean; active: boolean; configured: boolean; status: string | null; reason: string | null; expires_at: string | null } }
      record_guardian_flow: {
        Args: { wants_publisher: boolean }
        Returns: boolean
      }
      read_guardian_invitation: { Args: { token: string }; Returns: { terms: string; applicant: string } | null }
      submit_guardian_invitation: { Args: { token: string; guardian: string; relation: string; accepted: boolean }; Returns: string }
      admin_guardian_requests: { Args: Record<PropertyKey, never>; Returns: { id: string; applicant: string; guardian_name: string; guardian_email: string; relationship: string; terms: string; terms_version: number; submitted_at: string; recommendation: { verdict: string; reason: string } | null }[] }
      admin_decide_guardian_request: { Args: { request_id: string; approve: boolean; reason: string }; Returns: undefined }
      admin_remove_review: { Args: { _review_id: string; _reason: string }; Returns: undefined }
      admin_review_anomalies: { Args: Record<string, never>; Returns: { signal: string; subject_id: string | null; other_id: string | null; detail: string; occurrences: number }[] }
      appeal_review_decision: { Args: { _review_id: string; _reason: string }; Returns: undefined }
      admin_resolve_review_appeal: { Args: { _appeal_id: string; _decision: string; _note: string }; Returns: undefined }
      admin_moderate_review: { Args: { _review_id: string; _status: Database["public"]["Enums"]["review_status"]; _reason?: string | null }; Returns: undefined }
      submit_review_response: { Args: { _review_id: string; _body: string }; Returns: undefined }
      admin_moderate_review_response: { Args: { _response_id: string; _status: Database["public"]["Enums"]["review_status"] }; Returns: undefined }
      report_review: { Args: { _review_id: string; _reason: string; _details?: string | null }; Returns: undefined }
      appeal_review_report: { Args: { _report_id: string }; Returns: undefined }
      admin_resolve_review_report: { Args: { _report_id: string; _decision: string; _note: string }; Returns: undefined }
      edit_unpublished_review: { Args: { _review_id: string; _rating: number; _body: string | null; _tags?: string[] | null }; Returns: undefined }
      admin_archive_task: { Args: { _task_id: string }; Returns: undefined }
      get_task_fees: { Args: Record<PropertyKey, never>; Returns: Json }
      admin_get_task_fees: { Args: Record<PropertyKey, never>; Returns: Json }
      admin_set_task_fee: { Args: { _amount: number; _key: string }; Returns: Json }
      admin_set_charges_enabled: { Args: { _enabled: boolean }; Returns: Json }
      admin_set_insurance_enabled: { Args: { _enabled: boolean }; Returns: Json }
      mark_dispute_overcharge: { Args: { _id: string; _manual: boolean }; Returns: undefined }
      due_dispute_count: { Args: Record<PropertyKey, never>; Returns: number }
      admin_charge_disputes: {
        Args: { _include_resolved?: boolean }
        Returns: {
          id: string; reference: string; created_at: string; user_email: string | null; kind: string; item_id: string
          amount: number; details: string; inquiry_due: string; answer_due: string
          found_at: string | null; refund_due: string | null; urgent: boolean | null
          reserved: boolean; mine: boolean | null; credit: number | null; proof: string | null
          resolved_at: string | null; outcome: string | null; refund_amount: number | null
          answer: string | null; answer_sent_at: string | null
        }[]
      }
      my_marketing_eligible: { Args: never; Returns: boolean }
      marketing_allowed: { Args: { _user: string }; Returns: boolean }
      admin_set_plan_reminders: {
        Args: { _early_days: number | null; _final_days: number; _plan_id: string }
        Returns: undefined
      }
      admin_set_plan_price: {
        Args: {
          _actor: string
          _amount: number
          _plan_id: string
          _signature: string
        }
        Returns: Json
      }
      admin_set_review_status: {
        Args: {
          _review_id: string
          _status: Database["public"]["Enums"]["review_status"]
        }
        Returns: undefined
      }
      apply_paid_order: {
        Args: {
          _card_expiry: string
          _card_last4: string
          _deal_number: number
          _document_number: number
          _document_url: string
          _order_id: string
          _token: string
        }
        Returns: Json
      }
      apply_plan_upgrade: {
        Args: { _plan_id: string; _user_id: string }
        Returns: Json
      }
      apply_refund_cancellation: {
        Args: { _delete_task_ids: string[]; _user_id: string }
        Returns: Json
      }
      archive_record: {
        Args: {
          _record_data: Json
          _record_id: string
          _table: string
          _user_id: string
        }
        Returns: undefined
      }
      archive_task: {
        Args: { _task_id: string; _user_id: string }
        Returns: undefined
      }
      billing_charge_failed: {
        Args: { _charge_id: string; _code: number; _reason: string }
        Returns: Json
      }
      billing_charge_paid: {
        Args: {
          _charge_id: string
          _deal_number: number
          _document_number: number
          _document_url: string
        }
        Returns: Json
      }
      billing_claim_due_renewals: {
        Args: { _limit?: number }
        Returns: {
          cancel_at_period_end: boolean
          canceled_at: string | null
          card_expiry: string | null
          card_last4: string | null
          created_at: string
          current_period_end: string
          current_period_start: string
          first_paid_at: string | null
          id: string
          is_trial: boolean
          next_attempt_at: string | null
          pending_plan_id: string | null
          plan_id: string
          reminder_for_period_end: string | null
          renewal_attempts: number
          status: Database["public"]["Enums"]["subscription_status"]
          updated_at: string
          user_id: string
        }[]
        SetofOptions: {
          from: "*"
          to: "subscriptions"
          isOneToOne: false
          isSetofReturn: true
        }
      }
      billing_claim_reminders: {
        Args: never
        Returns: {
          amount: number
          current_period_end: string
          plan_id: string
          plan_name: string
          subscription_id: string
          user_id: string
        }[]
      }
      billing_finish_canceled: {
        Args: never
        Returns: {
          cancel_at_period_end: boolean
          canceled_at: string | null
          card_expiry: string | null
          card_last4: string | null
          created_at: string
          current_period_end: string
          current_period_start: string
          first_paid_at: string | null
          id: string
          is_trial: boolean
          next_attempt_at: string | null
          pending_plan_id: string | null
          plan_id: string
          reminder_for_period_end: string | null
          renewal_attempts: number
          status: Database["public"]["Enums"]["subscription_status"]
          updated_at: string
          user_id: string
        }[]
        SetofOptions: {
          from: "*"
          to: "subscriptions"
          isOneToOne: false
          isSetofReturn: true
        }
      }
      billing_setting_number: {
        Args: { _fallback: number; _key: string }
        Returns: number
      }
      cancel_refund_eligibility: { Args: { _user_id: string }; Returns: Json }
      cancel_task: { Args: { _task_id: string }; Returns: undefined }
      set_task_paused: { Args: { _task_id: string; _paused: boolean }; Returns: undefined }
      visible_paused_task_ids: { Args: { _task_ids: string[] }; Returns: string[] }
      withdraw_application: { Args: { _task_id: string }; Returns: undefined }
      update_task_details: {
        Args: {
          _task_id: string
          _name: string
          _short_desc: string
          _full_desc: string | null
          _payment: number
          _location: string | null
          _notes: string | null
          _scheduled_date: string | null
          _scheduled_time: string | null
          _duration_hours: number | null
        }
        Returns: undefined
      }
      cancel_task_plan: {
        Args: { _user_id: string }
        Returns: {
          is_first: boolean
          locked: boolean
          name: string
          task_id: string
        }[]
      }
      complete_subscription_card_update: {
        Args: { _charge_id: string; _token: string; _card_last4: string; _card_expiry: string }
        Returns: undefined
      }
      request_refund_review: { Args: { _order_id: string }; Returns: { id: string; requested_at: string } }
      admin_finish_notice: { Args: { _id: string; _resolution: string; _action: string; _keep_through: string | null }; Returns: undefined }
      admin_notice_retention: { Args: { _id: string; _action: string; _keep_through: string | null }; Returns: undefined }
      admin_cancellation_notices: { Args: { _include_handled?: boolean; _offset?: number }; Returns: {
        id_removed_at: string | null; id_delete_after: string | null; id_legal_hold: boolean; review_due: boolean
        id: string; reference: string; created_at: string; user_id: string | null; full_name: string
        id_number_tail: string; email: string; phone: string | null; details: string | null
        extended_review: boolean; confirmation_sent_at: string | null; subscription_status: string | null; plan_id: string | null
        handled_at: string | null; resolution: string | null
      }[] }
      admin_close_cancellation_notice: { Args: { _id: string; _resolution: string }; Returns: undefined }
      admin_close_refund_review: { Args: { _id: string; _resolution: string }; Returns: undefined }
      admin_refund_reviews: { Args: never; Returns: {
        id: string; requested_at: string; order_id: string; user_id: string | null; amount: number
        kind: string; paid_at: string | null; received_at: string | null; status: string
        reason: string | null; keep_charge: string | null; refund_alert: boolean; refunded_amount: number | null
      }[] }
      complete_task: { Args: { _task_id: string; _paid_each?: number }; Returns: undefined }
      enqueue_notification: {
        Args: {
          _data: Json
          _event: Database["public"]["Enums"]["notification_event"]
          _link: string
          _user_id: string
        }
        Returns: undefined
      }
      ensure_accepted_task_conversation: {
        Args: { _applicant_id: string; _task_id: string }
        Returns: string
      }
      get_public_profile: {
        Args: { _user_id: string }
        Returns: {
          avatar_url: string
          created_at: string
          first_name: string
          gender: Database["public"]["Enums"]["gender"]
          last_name: string
          user_id: string
        }[]
      }
      get_worker_completed_task_count: {
        Args: { _user_id: string }
        Returns: number
      }
      has_active_subscription: { Args: { _user_id: string }; Returns: boolean }
      is_chat_media_participant: {
        Args: { object_name: string }
        Returns: boolean
      }
      is_email_alias_taken: { Args: { p_email: string }; Returns: boolean }
      is_user_blocked: { Args: { uid: string }; Returns: boolean }
      mark_conversation_messages_read: {
        Args: { p_conversation_id: string }
        Returns: number
      }
      purchase_terms: { Args: Record<PropertyKey, never>; Returns: Json }
      my_purchase_documents: { Args: Record<PropertyKey, never>; Returns: Json[] }
      confirm_purchase_document: { Args: { _id: string }; Returns: undefined }
      my_publish_quote: { Args: { _insurance?: boolean }; Returns: Json }
      normalize_email: { Args: { p_email: string }; Returns: string }
      purge_expired_archives: { Args: never; Returns: number }
      record_task_view: { Args: { _task_id: string }; Returns: number }
      redeem_family_link_code: {
        Args: { _code_hash: string; _parent_user_id: string }
        Returns: string
      }
      resubmit_draft_task: { Args: { _task_id: string }; Returns: Json }
      run_billing_renew: { Args: never; Returns: undefined }
      run_parent_digest: { Args: never; Returns: undefined }
      run_quiet_digest: { Args: never; Returns: undefined }
      save_payment_method: {
        Args: {
          _card_expiry: string
          _card_last4: string
          _token: string
          _user_id: string
        }
        Returns: undefined
      }
      start_trial: {
        Args: {
          _card_expiry?: string
          _card_last4?: string
          _plan_id: string
          _trial_days?: number
          _user_id: string
        }
        Returns: Json
      }
      switch_my_role: {
        Args: { target_role: Database["public"]["Enums"]["app_role"] }
        Returns: Database["public"]["Enums"]["app_role"]
      }
      get_my_active_role: {
        Args: Record<PropertyKey, never>
        Returns: Database["public"]["Enums"]["app_role"] | null
      }
      set_my_birth_date: {
        Args: { _birth_date: string }
        Returns: undefined
      }
      task_billing_enabled: { Args: never; Returns: boolean }
      task_billing_maintenance: { Args: never; Returns: Json }
      task_is_live: { Args: { _task_id: string }; Returns: boolean }
      task_publish_quote: {
        Args: { _insurance: boolean; _user_id: string }
        Returns: Json
      }
      task_fee_outcome: {
        Args: { _task_id: string }
        Returns: Json
      }
      task_review_decide: {
        Args: {
          _admin_id: string
          _approve: boolean
          _note?: string
          _task_id: string
        }
        Returns: Json
      }
      task_went_live: {
        Args: { _task: Database["public"]["Tables"]["tasks"]["Row"] }
        Returns: undefined
      }
    }
    Enums: {
      app_role: "tasker" | "bee" | "parent" | "admin"
      application_status: "pending" | "accepted" | "rejected"
      delivery_status: "sent" | "failed" | "skipped"
      gender: "male" | "female" | "unspecified"
      notification_channel: "email" | "push"
      notification_event:
        | "application_received"
        | "application_decided"
        | "message_received"
        | "review_approved"
        | "review_reminder"
        | "review_rejected"
        | "review_response_approved"
        | "review_report_resolved"
        | "review_appeal_resolved"
        | "task_completed"
        | "parent_child_accepted"
        | "parent_digest"
        | "family_link_code"
        | "quiet_hours_digest"
        | "task_cancelled"
        | "task_edited"
        | "task_deleted"
        | "parent_contact_requested"
        | "billing_renewal_reminder"
        | "billing_payment_succeeded"
        | "billing_payment_failed"
        | "billing_subscription_canceled"
        | "billing_subscription_ended"
        | "billing_refunded"
        | "task_approved"
        | "task_refunded"
        | "task_rejected"
        | "task_payment_failed"
        | "task_payment_reminder"
        | "task_returned_to_draft"
        | "tasks_hidden"
        | "billing_plan_changed"
      payment_order_kind: "initial" | "renewal"
      payment_order_status: "pending" | "paid" | "failed" | "refunded"
      payment_type: "task" | "hour"
      review_status: "pending" | "approved" | "rejected"
      subscription_status: "active" | "past_due" | "canceled" | "expired"
      task_category:
        | "housework"
        | "handyman"
        | "tutoring"
        | "babysitting"
        | "pets"
        | "gardening"
        | "other"
      task_publish_state:
        | "live"
        | "pending_review"
        | "awaiting_charge"
        | "pending_payment"
        | "draft"
        | "rejected"
        | "hidden"
      task_status:
        | "open"
        | "accepted"
        | "in_progress"
        | "completed"
        | "cancelled"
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
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
        DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])
    : never = never,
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
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never = never,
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
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never = never,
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
  EnumName extends DefaultSchemaEnumNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"]
    : never = never,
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
  CompositeTypeName extends PublicCompositeTypeNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"]
    : never = never,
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
      app_role: ["tasker", "bee", "parent", "admin"],
      application_status: ["pending", "accepted", "rejected"],
      delivery_status: ["sent", "failed", "skipped"],
      gender: ["male", "female", "unspecified"],
      notification_channel: ["email", "push"],
      notification_event: [
        "application_received",
        "application_decided",
        "message_received",
        "review_approved",
        "review_reminder",
        "review_rejected",
        "review_response_approved",
        "review_report_resolved",
        "review_appeal_resolved",
        "task_completed",
        "parent_child_accepted",
        "parent_digest",
        "family_link_code",
        "quiet_hours_digest",
        "task_cancelled",
        "task_edited",
        "task_deleted",
        "parent_contact_requested",
        "billing_renewal_reminder",
        "billing_payment_succeeded",
        "billing_payment_failed",
        "billing_subscription_canceled",
        "billing_subscription_ended",
        "billing_refunded",
        "task_approved",
        "task_refunded",
        "task_rejected",
        "task_payment_failed",
        "task_payment_reminder",
        "task_returned_to_draft",
        "tasks_hidden",
        "billing_plan_changed",
      ],
      payment_order_kind: ["initial", "renewal"],
      payment_order_status: ["pending", "paid", "failed", "refunded"],
      payment_type: ["task", "hour"],
      review_status: ["pending", "approved", "rejected"],
      subscription_status: ["active", "past_due", "canceled", "expired"],
      task_category: [
        "housework",
        "handyman",
        "tutoring",
        "babysitting",
        "pets",
        "gardening",
        "other",
      ],
      task_publish_state: [
        "live",
        "pending_review",
        "awaiting_charge",
        "pending_payment",
        "draft",
        "rejected",
        "hidden",
      ],
      task_status: [
        "open",
        "accepted",
        "in_progress",
        "completed",
        "cancelled",
      ],
    },
  },
} as const
