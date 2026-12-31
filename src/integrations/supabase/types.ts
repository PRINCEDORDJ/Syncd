export type Json = string | number | boolean | null | { [key: string]: Json | undefined } | Json[];

export type Database = {
  // Allows to automatically instantiate createClient with right options
  // instead of createClient<Database, { PostgrestVersion: 'XX' }>(URL, KEY)
  __InternalSupabase: {
    PostgrestVersion: "14.5";
  };
  public: {
    Tables: {
      chat_messages: {
        Row: {
          attachment_data: Json;
          attachments: Json;
          canvas_edited: boolean;
          content: string;
          created_at: string;
          draft_id: string | null;
          id: string;
          is_canvas_update: boolean;
          role: string;
          thread_id: string;
          user_id: string;
          workspace_id: string;
        };
        Insert: {
          attachment_data?: Json;
          attachments?: Json;
          canvas_edited?: boolean;
          content: string;
          created_at?: string;
          draft_id?: string | null;
          id?: string;
          is_canvas_update?: boolean;
          role: string;
          thread_id: string;
          user_id: string;
          workspace_id: string;
        };
        Update: {
          attachment_data?: Json;
          attachments?: Json;
          canvas_edited?: boolean;
          content?: string;
          created_at?: string;
          draft_id?: string | null;
          id?: string;
          is_canvas_update?: boolean;
          role?: string;
          thread_id?: string;
          user_id?: string;
          workspace_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "chat_messages_draft_id_fkey";
            columns: ["draft_id"];
            isOneToOne: false;
            referencedRelation: "drafts";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "chat_messages_thread_id_fkey";
            columns: ["thread_id"];
            isOneToOne: false;
            referencedRelation: "chat_threads";
            referencedColumns: ["thread_id"];
          },
          {
            foreignKeyName: "chat_messages_workspace_id_fkey";
            columns: ["workspace_id"];
            isOneToOne: false;
            referencedRelation: "workspaces";
            referencedColumns: ["id"];
          },
        ];
      };
      chat_threads: {
        Row: {
          created_at: string;
          draft_id: string | null;
          id: string;
          last_message_at: string;
          last_message_preview: string;
          thread_id: string;
          title: string;
          user_id: string;
          workspace_id: string;
        };
        Insert: {
          created_at?: string;
          draft_id?: string | null;
          id?: string;
          last_message_at?: string;
          last_message_preview?: string;
          thread_id: string;
          title?: string;
          user_id: string;
          workspace_id: string;
        };
        Update: {
          created_at?: string;
          draft_id?: string | null;
          id?: string;
          last_message_at?: string;
          last_message_preview?: string;
          thread_id?: string;
          title?: string;
          user_id?: string;
          workspace_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "chat_threads_draft_id_fkey";
            columns: ["draft_id"];
            isOneToOne: false;
            referencedRelation: "drafts";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "chat_threads_user_id_fkey";
            columns: ["user_id"];
            isOneToOne: false;
            referencedRelation: "users";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "chat_threads_workspace_id_fkey";
            columns: ["workspace_id"];
            isOneToOne: false;
            referencedRelation: "workspaces";
            referencedColumns: ["id"];
          },
        ];
      };
      credit_transactions: {
        Row: {
          amount: number;
          created_at: string;
          description: string | null;
          id: string;
          type: string;
          user_id: string;
        };
        Insert: {
          amount: number;
          created_at?: string;
          description?: string | null;
          id?: string;
          type: string;
          user_id: string;
        };
        Update: {
          amount?: number;
          created_at?: string;
          description?: string | null;
          id?: string;
          type?: string;
          user_id?: string;
        };
        Relationships: [];
      };
      drafts: {
        Row: {
          attachments: Json;
          char_count: number;
          content: string;
          created_at: string;
          id: string;
          images: string[];
          linkedin_connection_id: string | null;
          linkedin_post_urn: string | null;
          media_bytes: number;
          published: boolean;
          published_at: string | null;
          raw_input: string;
          schedule_error: string | null;
          schedule_status: string;
          scheduled_at: string | null;
          team_id: string | null;
          thread_id: string | null;
          title: string;
          tone: string;
          updated_at: string;
          user_id: string;
          videos: Json;
          workspace_id: string;
        };
        Insert: {
          attachments?: Json;
          char_count?: number;
          content?: string;
          created_at?: string;
          id?: string;
          images?: string[];
          linkedin_connection_id?: string | null;
          linkedin_post_urn?: string | null;
          media_bytes?: number;
          published?: boolean;
          published_at?: string | null;
          raw_input?: string;
          schedule_error?: string | null;
          schedule_status?: string;
          scheduled_at?: string | null;
          team_id?: string | null;
          thread_id?: string | null;
          title?: string;
          tone?: string;
          updated_at?: string;
          user_id: string;
          videos?: Json;
          workspace_id: string;
        };
        Update: {
          attachments?: Json;
          char_count?: number;
          content?: string;
          created_at?: string;
          id?: string;
          images?: string[];
          linkedin_connection_id?: string | null;
          linkedin_post_urn?: string | null;
          media_bytes?: number;
          published?: boolean;
          published_at?: string | null;
          raw_input?: string;
          schedule_error?: string | null;
          schedule_status?: string;
          scheduled_at?: string | null;
          team_id?: string | null;
          thread_id?: string | null;
          title?: string;
          tone?: string;
          updated_at?: string;
          user_id?: string;
          videos?: Json;
          workspace_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "drafts_team_id_fkey";
            columns: ["team_id"];
            isOneToOne: false;
            referencedRelation: "teams";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "drafts_workspace_id_fkey";
            columns: ["workspace_id"];
            isOneToOne: false;
            referencedRelation: "workspaces";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "drafts_linkedin_connection_id_fkey";
            columns: ["linkedin_connection_id"];
            isOneToOne: false;
            referencedRelation: "linkedin_connections";
            referencedColumns: ["id"];
          },
        ];
      };
      linkedin_connections: {
        Row: {
          access_token: string;
          created_at: string;
          expires_at: string;
          id: string;
          linkedin_member_urn: string;
          linkedin_name: string | null;
          linkedin_picture_url: string | null;
          refresh_token: string | null;
          scope: string | null;
          updated_at: string;
          user_id: string;
        };
        Insert: {
          access_token: string;
          created_at?: string;
          expires_at: string;
          id?: string;
          linkedin_member_urn: string;
          linkedin_name?: string | null;
          linkedin_picture_url?: string | null;
          refresh_token?: string | null;
          scope?: string | null;
          updated_at?: string;
          user_id: string;
        };
        Update: {
          access_token?: string;
          created_at?: string;
          expires_at?: string;
          id?: string;
          linkedin_member_urn?: string;
          linkedin_name?: string | null;
          linkedin_picture_url?: string | null;
          refresh_token?: string | null;
          scope?: string | null;
          updated_at?: string;
          user_id?: string;
        };
        Relationships: [];
      };
      linkedin_post_stats: {
        Row: {
          comments: number;
          draft_id: string;
          fetched_at: string;
          last_refresh_error: string | null;
          linkedin_connection_id: string | null;
          linkedin_post_urn: string;
          reactions: number;
          refresh_after: string;
          reposts: number;
          shares: number;
          updated_at: string;
          user_id: string;
        };
        Insert: {
          comments?: number;
          draft_id: string;
          fetched_at?: string;
          last_refresh_error?: string | null;
          linkedin_connection_id?: string | null;
          linkedin_post_urn: string;
          reactions?: number;
          refresh_after?: string;
          reposts?: number;
          shares?: number;
          updated_at?: string;
          user_id: string;
        };
        Update: {
          comments?: number;
          draft_id?: string;
          fetched_at?: string;
          last_refresh_error?: string | null;
          linkedin_connection_id?: string | null;
          linkedin_post_urn?: string;
          reactions?: number;
          refresh_after?: string;
          reposts?: number;
          shares?: number;
          updated_at?: string;
          user_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "linkedin_post_stats_draft_id_fkey";
            columns: ["draft_id"];
            isOneToOne: true;
            referencedRelation: "drafts";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "linkedin_post_stats_linkedin_connection_id_fkey";
            columns: ["linkedin_connection_id"];
            isOneToOne: false;
            referencedRelation: "linkedin_connections";
            referencedColumns: ["id"];
          },
        ];
      };
      linkedin_oauth_states: {
        Row: {
          created_at: string;
          redirect_to: string | null;
          state: string;
          user_id: string;
        };
        Insert: {
          created_at?: string;
          redirect_to?: string | null;
          state: string;
          user_id: string;
        };
        Update: {
          created_at?: string;
          redirect_to?: string | null;
          state?: string;
          user_id?: string;
        };
        Relationships: [];
      };
      media_assets: {
        Row: {
          bucket: string | null;
          bytes_counted: boolean;
          created_at: string;
          created_by: string | null;
          declared_mime: string;
          declared_size: number;
          deleted_at: string | null;
          draft_id: string | null;
          id: string;
          kind: string;
          original_name: string;
          provider: string;
          size_bytes: number | null;
          status: string;
          storage_key: string | null;
          updated_at: string;
          verified_at: string | null;
          verified_mime: string | null;
          workspace_id: string;
        };
        Insert: {
          bucket?: string | null;
          bytes_counted?: boolean;
          created_at?: string;
          created_by?: string | null;
          declared_mime: string;
          declared_size: number;
          deleted_at?: string | null;
          draft_id?: string | null;
          id: string;
          kind?: string;
          original_name: string;
          provider: string;
          size_bytes?: number | null;
          status: string;
          storage_key?: string | null;
          updated_at?: string;
          verified_at?: string | null;
          verified_mime?: string | null;
          workspace_id: string;
        };
        Update: {
          bucket?: string | null;
          bytes_counted?: boolean;
          created_at?: string;
          created_by?: string | null;
          declared_mime?: string;
          declared_size?: number;
          deleted_at?: string | null;
          draft_id?: string | null;
          id?: string;
          kind?: string;
          original_name?: string;
          provider?: string;
          size_bytes?: number | null;
          status?: string;
          storage_key?: string | null;
          updated_at?: string;
          verified_at?: string | null;
          verified_mime?: string | null;
          workspace_id?: string;
        };
        Relationships: [];
      };
      media_upload_sessions: {
        Row: {
          asset_id: string;
          completed_at: string | null;
          created_at: string;
          created_by: string | null;
          expires_at: string;
          id: string;
          part_size: number | null;
          r2_upload_id: string | null;
          reserved_bytes: number;
          status: string;
          storage_key: string;
          total_parts: number | null;
          upload_type: string;
          workspace_id: string;
        };
        Insert: {
          asset_id: string;
          completed_at?: string | null;
          created_at?: string;
          created_by?: string | null;
          expires_at: string;
          id: string;
          part_size?: number | null;
          r2_upload_id?: string | null;
          reserved_bytes: number;
          status: string;
          storage_key: string;
          total_parts?: number | null;
          upload_type: string;
          workspace_id: string;
        };
        Update: {
          asset_id?: string;
          completed_at?: string | null;
          created_at?: string;
          created_by?: string | null;
          expires_at?: string;
          id?: string;
          part_size?: number | null;
          r2_upload_id?: string | null;
          reserved_bytes?: number;
          status?: string;
          storage_key?: string;
          total_parts?: number | null;
          upload_type?: string;
          workspace_id?: string;
        };
        Relationships: [];
      };
      notifications: {
        Row: {
          created_at: string;
          id: string;
          payload: Json;
          read_at: string | null;
          type: string;
          user_id: string;
        };
        Insert: {
          created_at?: string;
          id?: string;
          payload?: Json;
          read_at?: string | null;
          type: string;
          user_id: string;
        };
        Update: {
          created_at?: string;
          id?: string;
          payload?: Json;
          read_at?: string | null;
          type?: string;
          user_id?: string;
        };
        Relationships: [];
      };
      profiles: {
        Row: {
          active_workspace_id: string | null;
          avatar_url: string | null;
          created_at: string;
          display_name: string | null;
          id: string;
          updated_at: string;
          user_id: string;
          writing_instructions: string;
        };
        Insert: {
          active_workspace_id?: string | null;
          avatar_url?: string | null;
          created_at?: string;
          display_name?: string | null;
          id?: string;
          updated_at?: string;
          user_id: string;
          writing_instructions?: string;
        };
        Update: {
          active_workspace_id?: string | null;
          avatar_url?: string | null;
          created_at?: string;
          display_name?: string | null;
          id?: string;
          updated_at?: string;
          user_id?: string;
          writing_instructions?: string;
        };
        Relationships: [
          {
            foreignKeyName: "profiles_active_workspace_id_fkey";
            columns: ["active_workspace_id"];
            isOneToOne: false;
            referencedRelation: "workspaces";
            referencedColumns: ["id"];
          },
        ];
      };
      polar_webhook_events: {
        Row: {
          attempts: number;
          event_id: string;
          outcome: string;
          reason: string | null;
          received_at: string;
          type: string;
          updated_at: string;
        };
        Insert: {
          attempts?: number;
          event_id: string;
          outcome?: string;
          reason?: string | null;
          received_at?: string;
          type: string;
          updated_at?: string;
        };
        Update: {
          attempts?: number;
          event_id?: string;
          outcome?: string;
          reason?: string | null;
          received_at?: string;
          type?: string;
          updated_at?: string;
        };
        Relationships: [];
      };
      subscriptions: {
        Row: {
          cancel_at_period_end: boolean;
          created_at: string;
          current_period_end: string | null;
          id: string;
          plan: Database["public"]["Enums"]["plan_tier"];
          polar_customer_id: string | null;
          polar_product_id: string | null;
          polar_subscription_id: string | null;
          seats: number;
          status: Database["public"]["Enums"]["subscription_status"];
          trial_end: string | null;
          updated_at: string;
          user_id: string;
        };
        Insert: {
          cancel_at_period_end?: boolean;
          created_at?: string;
          current_period_end?: string | null;
          id?: string;
          plan?: Database["public"]["Enums"]["plan_tier"];
          polar_customer_id?: string | null;
          polar_product_id?: string | null;
          polar_subscription_id?: string | null;
          seats?: number;
          status?: Database["public"]["Enums"]["subscription_status"];
          trial_end?: string | null;
          updated_at?: string;
          user_id: string;
        };
        Update: {
          cancel_at_period_end?: boolean;
          created_at?: string;
          current_period_end?: string | null;
          id?: string;
          plan?: Database["public"]["Enums"]["plan_tier"];
          polar_customer_id?: string | null;
          polar_product_id?: string | null;
          polar_subscription_id?: string | null;
          seats?: number;
          status?: Database["public"]["Enums"]["subscription_status"];
          trial_end?: string | null;
          updated_at?: string;
          user_id?: string;
        };
        Relationships: [];
      };
      team_members: {
        Row: {
          accepted_at: string | null;
          email: string;
          expires_at: string;
          id: string;
          invite_token: string | null;
          invited_at: string;
          role: Database["public"]["Enums"]["team_role"];
          team_id: string;
          user_id: string | null;
        };
        Insert: {
          accepted_at?: string | null;
          email: string;
          expires_at?: string;
          id?: string;
          invite_token?: string | null;
          invited_at?: string;
          role?: Database["public"]["Enums"]["team_role"];
          team_id: string;
          user_id?: string | null;
        };
        Update: {
          accepted_at?: string | null;
          email?: string;
          expires_at?: string;
          id?: string;
          invite_token?: string | null;
          invited_at?: string;
          role?: Database["public"]["Enums"]["team_role"];
          team_id?: string;
          user_id?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: "team_members_team_id_fkey";
            columns: ["team_id"];
            isOneToOne: false;
            referencedRelation: "teams";
            referencedColumns: ["id"];
          },
        ];
      };
      teams: {
        Row: {
          created_at: string;
          id: string;
          name: string;
          owner_id: string;
          updated_at: string;
        };
        Insert: {
          created_at?: string;
          id?: string;
          name?: string;
          owner_id: string;
          updated_at?: string;
        };
        Update: {
          created_at?: string;
          id?: string;
          name?: string;
          owner_id?: string;
          updated_at?: string;
        };
        Relationships: [];
      };
      user_credits: {
        Row: {
          daily_credits_used: number;
          last_daily_reset: string;
          last_monthly_reset: string;
          subscription_credits: number;
          topup_credits: number;
          updated_at: string;
          workspace_id: string;
        };
        Insert: {
          daily_credits_used?: number;
          last_daily_reset?: string;
          last_monthly_reset?: string;
          subscription_credits?: number;
          topup_credits?: number;
          updated_at?: string;
          workspace_id: string;
        };
        Update: {
          daily_credits_used?: number;
          last_daily_reset?: string;
          last_monthly_reset?: string;
          subscription_credits?: number;
          topup_credits?: number;
          updated_at?: string;
          workspace_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "user_credits_workspace_id_fkey";
            columns: ["workspace_id"];
            isOneToOne: true;
            referencedRelation: "workspaces";
            referencedColumns: ["id"];
          },
        ];
      };
      user_onboarding: {
        Row: {
          completed_at: string | null;
          created_at: string;
          display_name: string | null;
          project_name: string | null;
          status: Database["public"]["Enums"]["onboarding_status"];
          updated_at: string;
          user_id: string;
          workspace_name: string | null;
        };
        Insert: {
          completed_at?: string | null;
          created_at?: string;
          display_name?: string | null;
          project_name?: string | null;
          status?: Database["public"]["Enums"]["onboarding_status"];
          updated_at?: string;
          user_id: string;
          workspace_name?: string | null;
        };
        Update: {
          completed_at?: string | null;
          created_at?: string;
          display_name?: string | null;
          project_name?: string | null;
          status?: Database["public"]["Enums"]["onboarding_status"];
          updated_at?: string;
          user_id?: string;
          workspace_name?: string | null;
        };
        Relationships: [];
      };
      user_roles: {
        Row: {
          created_at: string;
          id: string;
          role: Database["public"]["Enums"]["app_role"];
          user_id: string;
        };
        Insert: {
          created_at?: string;
          id?: string;
          role: Database["public"]["Enums"]["app_role"];
          user_id: string;
        };
        Update: {
          created_at?: string;
          id?: string;
          role?: Database["public"]["Enums"]["app_role"];
          user_id?: string;
        };
        Relationships: [];
      };
      user_storage: {
        Row: {
          bytes_used: number;
          updated_at: string;
          workspace_id: string;
        };
        Insert: {
          bytes_used?: number;
          updated_at?: string;
          workspace_id: string;
        };
        Update: {
          bytes_used?: number;
          updated_at?: string;
          workspace_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "user_storage_workspace_id_fkey";
            columns: ["workspace_id"];
            isOneToOne: true;
            referencedRelation: "workspaces";
            referencedColumns: ["id"];
          },
        ];
      };
      workspace_invites: {
        Row: {
          created_at: string;
          email: string | null;
          expires_at: string;
          id: string;
          invited_by: string | null;
          invited_user_id: string | null;
          role: Database["public"]["Enums"]["workspace_role"];
          status: Database["public"]["Enums"]["invite_status"];
          team_id: string | null;
          updated_at: string;
          workspace_id: string;
        };
        Insert: {
          created_at?: string;
          email?: string | null;
          expires_at?: string;
          id?: string;
          invited_by?: string | null;
          invited_user_id?: string | null;
          role?: Database["public"]["Enums"]["workspace_role"];
          status?: Database["public"]["Enums"]["invite_status"];
          team_id?: string | null;
          updated_at?: string;
          workspace_id: string;
        };
        Update: {
          created_at?: string;
          email?: string | null;
          expires_at?: string;
          id?: string;
          invited_by?: string | null;
          invited_user_id?: string | null;
          role?: Database["public"]["Enums"]["workspace_role"];
          status?: Database["public"]["Enums"]["invite_status"];
          team_id?: string | null;
          updated_at?: string;
          workspace_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "workspace_invites_team_id_fkey";
            columns: ["team_id"];
            isOneToOne: false;
            referencedRelation: "teams";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "workspace_invites_workspace_id_fkey";
            columns: ["workspace_id"];
            isOneToOne: false;
            referencedRelation: "workspaces";
            referencedColumns: ["id"];
          },
        ];
      };
      workspace_members: {
        Row: {
          accepted_at: string | null;
          created_at: string;
          id: string;
          invited_by: string | null;
          role: Database["public"]["Enums"]["workspace_role"];
          status: Database["public"]["Enums"]["grant_status"];
          updated_at: string;
          user_id: string;
          workspace_id: string;
        };
        Insert: {
          accepted_at?: string | null;
          created_at?: string;
          id?: string;
          invited_by?: string | null;
          role?: Database["public"]["Enums"]["workspace_role"];
          status?: Database["public"]["Enums"]["grant_status"];
          updated_at?: string;
          user_id: string;
          workspace_id: string;
        };
        Update: {
          accepted_at?: string | null;
          created_at?: string;
          id?: string;
          invited_by?: string | null;
          role?: Database["public"]["Enums"]["workspace_role"];
          status?: Database["public"]["Enums"]["grant_status"];
          updated_at?: string;
          user_id?: string;
          workspace_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "workspace_members_workspace_id_fkey";
            columns: ["workspace_id"];
            isOneToOne: false;
            referencedRelation: "workspaces";
            referencedColumns: ["id"];
          },
        ];
      };
      workspace_team_access: {
        Row: {
          accepted_at: string | null;
          created_at: string;
          id: string;
          invited_by: string | null;
          role: Database["public"]["Enums"]["workspace_role"];
          status: Database["public"]["Enums"]["grant_status"];
          team_id: string;
          updated_at: string;
          workspace_id: string;
        };
        Insert: {
          accepted_at?: string | null;
          created_at?: string;
          id?: string;
          invited_by?: string | null;
          role?: Database["public"]["Enums"]["workspace_role"];
          status?: Database["public"]["Enums"]["grant_status"];
          team_id: string;
          updated_at?: string;
          workspace_id: string;
        };
        Update: {
          accepted_at?: string | null;
          created_at?: string;
          id?: string;
          invited_by?: string | null;
          role?: Database["public"]["Enums"]["workspace_role"];
          status?: Database["public"]["Enums"]["grant_status"];
          team_id?: string;
          updated_at?: string;
          workspace_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "workspace_team_access_team_id_fkey";
            columns: ["team_id"];
            isOneToOne: false;
            referencedRelation: "teams";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "workspace_team_access_workspace_id_fkey";
            columns: ["workspace_id"];
            isOneToOne: false;
            referencedRelation: "workspaces";
            referencedColumns: ["id"];
          },
        ];
      };
      workspaces: {
        Row: {
          created_at: string;
          id: string;
          name: string;
          owner_id: string;
          updated_at: string;
        };
        Insert: {
          created_at?: string;
          id?: string;
          name: string;
          owner_id: string;
          updated_at?: string;
        };
        Update: {
          created_at?: string;
          id?: string;
          name?: string;
          owner_id?: string;
          updated_at?: string;
        };
        Relationships: [];
      };
    };
    Views: {
      [_ in never]: never;
    };
    Functions: {
      accept_team_invite: {
        Args: { p_token: string };
        Returns: {
          accepted_at: string | null;
          email: string;
          expires_at: string;
          id: string;
          invite_token: string | null;
          invited_at: string;
          role: Database["public"]["Enums"]["team_role"];
          team_id: string;
          user_id: string | null;
        };
        SetofOptions: {
          from: "*";
          to: "team_members";
          isOneToOne: true;
          isSetofReturn: false;
        };
      };
      accept_workspace_invite: {
        Args: { p_invite_id: string };
        Returns: Json;
      };
      can_manage_workspace: {
        Args: { _user_id: string; _workspace_id: string };
        Returns: boolean;
      };
      cleanup_linkedin_oauth_states: { Args: never; Returns: undefined };
      complete_user_onboarding: {
        Args: {
          p_display_name?: string;
          p_project_name?: string;
          p_workspace_name?: string;
        };
        Returns: {
          completed_at: string | null;
          created_at: string;
          display_name: string | null;
          project_name: string | null;
          status: Database["public"]["Enums"]["onboarding_status"];
          updated_at: string;
          user_id: string;
          workspace_name: string | null;
        };
        SetofOptions: {
          from: "*";
          to: "user_onboarding";
          isOneToOne: true;
          isSetofReturn: false;
        };
      };
      attach_media_to_draft: {
        Args: {
          p_actor: string;
          p_asset_ids: string[];
          p_draft_id: string;
          p_workspace_id: string;
        };
        Returns: undefined;
      };
      commit_media_upload: {
        Args: {
          p_actual_size: number;
          p_session_id: string;
          p_verified_mime: string;
          p_workspace_id: string;
        };
        Returns: Json;
      };
      consume_credit: {
        Args: { _user_id: string; _workspace_id?: string };
        Returns: Json;
      };
      create_workspace_invite: {
        Args: {
          p_email: string;
          p_role?: Database["public"]["Enums"]["workspace_role"];
          p_workspace_id: string;
        };
        Returns: Json;
      };
      apply_team_seat_change: {
        Args: { _seats: number; _user_id: string };
        Returns: undefined;
      };
      claim_webhook_event: {
        Args: { _event_id: string; _type: string };
        Returns: string;
      };
      complete_webhook_event: {
        Args: { _event_id: string; _outcome: string; _reason?: string | null };
        Returns: undefined;
      };
      decline_workspace_invite: {
        Args: { p_invite_id: string };
        Returns: Json;
      };
      expire_linkedin_connections: { Args: never; Returns: number };
      finalize_media_deletion: {
        Args: { p_asset_id: string };
        Returns: Json;
      };
      mark_media_delete_pending: {
        Args: { p_asset_id: string };
        Returns: Json;
      };
      reserve_media_upload: {
        Args: {
          p_asset_id: string;
          p_bucket: string;
          p_created_by: string;
          p_declared_mime: string;
          p_declared_size: number;
          p_draft_id: string | null;
          p_expires_at: string;
          p_original_name: string;
          p_part_size: number | null;
          p_session_id: string;
          p_storage_key: string;
          p_total_parts: number | null;
          p_upload_type: string;
          p_workspace_id: string;
        };
        Returns: Json;
      };
      get_post_signup_context: { Args: never; Returns: Json };
      get_team_invite: {
        Args: { p_token: string };
        Returns: Json;
      };
      get_team_role: {
        Args: { _team_id: string; _user_id: string };
        Returns: Database["public"]["Enums"]["team_role"];
      };
      get_user_plan: {
        Args: { _user_id: string };
        Returns: Database["public"]["Enums"]["plan_tier"];
      };
      get_workspace_plan: {
        Args: { p_workspace_id: string };
        Returns: Database["public"]["Enums"]["plan_tier"];
      };
      grant_subscription_credits: {
        Args: { _amount: number; _reason: string; _user_id: string };
        Returns: undefined;
      };
      grant_topup_credits: {
        Args: { _amount: number; _user_id: string };
        Returns: undefined;
      };
      handle_plan_change: {
        Args: {
          _new_plan: Database["public"]["Enums"]["plan_tier"];
          _old_plan: Database["public"]["Enums"]["plan_tier"];
          _user_id: string;
        };
        Returns: undefined;
      };
      has_role: {
        Args: {
          _role: Database["public"]["Enums"]["app_role"];
          _user_id: string;
        };
        Returns: boolean;
      };
      has_workspace_access: {
        Args: { _user_id: string; _workspace_id: string };
        Returns: boolean;
      };
      has_workspace_edit_access: {
        Args: { _user_id: string; _workspace_id: string };
        Returns: boolean;
      };
      is_team_member: {
        Args: { _team_id: string; _user_id: string };
        Returns: boolean;
      };
      link_pending_invites: { Args: never; Returns: Json };
      refund_credit: {
        Args: {
          _credit_type?: string;
          _reason?: string;
          _user_id: string;
          _workspace_id?: string;
        };
        Returns: undefined;
      };
      reset_daily_credits: { Args: never; Returns: undefined };
      revoke_workspace_invite: {
        Args: { p_invite_id: string };
        Returns: Json;
      };
      set_active_workspace: {
        Args: { p_workspace_id: string };
        Returns: Json;
      };
      workspace_storage_limit: {
        Args: { p_plan: Database["public"]["Enums"]["plan_tier"] };
        Returns: number;
      };
    };
    Enums: {
      app_role: "admin" | "moderator" | "user";
      grant_status: "active" | "inactive" | "revoked";
      invite_status: "pending" | "accepted" | "declined" | "revoked" | "expired";
      onboarding_status: "pending" | "in_progress" | "complete";
      plan_tier: "trial" | "studio" | "teams";
      subscription_status: "active" | "canceled" | "past_due" | "expired" | "trialing";
      team_role: "owner" | "editor" | "viewer";
      workspace_role: "owner" | "admin" | "member";
    };
    CompositeTypes: {
      [_ in never]: never;
    };
  };
};

type DatabaseWithoutInternals = Omit<Database, "__InternalSupabase">;

type DefaultSchema = DatabaseWithoutInternals[Extract<keyof Database, "public">];

export type Tables<
  DefaultSchemaTableNameOrOptions extends
    | keyof (DefaultSchema["Tables"] & DefaultSchema["Views"])
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals;
  }
    ? keyof (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
        DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals;
}
  ? (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
      DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])[TableName] extends {
      Row: infer R;
    }
    ? R
    : never
  : DefaultSchemaTableNameOrOptions extends keyof (DefaultSchema["Tables"] & DefaultSchema["Views"])
    ? (DefaultSchema["Tables"] & DefaultSchema["Views"])[DefaultSchemaTableNameOrOptions] extends {
        Row: infer R;
      }
      ? R
      : never
    : never;

export type TablesInsert<
  DefaultSchemaTableNameOrOptions extends
    keyof DefaultSchema["Tables"] | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals;
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals;
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Insert: infer I;
    }
    ? I
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Insert: infer I;
      }
      ? I
      : never
    : never;

export type TablesUpdate<
  DefaultSchemaTableNameOrOptions extends
    keyof DefaultSchema["Tables"] | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals;
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals;
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Update: infer U;
    }
    ? U
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Update: infer U;
      }
      ? U
      : never
    : never;

export type Enums<
  DefaultSchemaEnumNameOrOptions extends
    keyof DefaultSchema["Enums"] | { schema: keyof DatabaseWithoutInternals },
  EnumName extends (DefaultSchemaEnumNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals;
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"]
    : never) = never,
> = DefaultSchemaEnumNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals;
}
  ? DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"][EnumName]
  : DefaultSchemaEnumNameOrOptions extends keyof DefaultSchema["Enums"]
    ? DefaultSchema["Enums"][DefaultSchemaEnumNameOrOptions]
    : never;

export type CompositeTypes<
  PublicCompositeTypeNameOrOptions extends
    keyof DefaultSchema["CompositeTypes"] | { schema: keyof DatabaseWithoutInternals },
  CompositeTypeName extends (PublicCompositeTypeNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals;
  }
    ? keyof DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"]
    : never) = never,
> = PublicCompositeTypeNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals;
}
  ? DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"][CompositeTypeName]
  : PublicCompositeTypeNameOrOptions extends keyof DefaultSchema["CompositeTypes"]
    ? DefaultSchema["CompositeTypes"][PublicCompositeTypeNameOrOptions]
    : never;

export const Constants = {
  public: {
    Enums: {
      app_role: ["admin", "moderator", "user"],
      grant_status: ["active", "inactive", "revoked"],
      invite_status: ["pending", "accepted", "declined", "revoked", "expired"],
      onboarding_status: ["pending", "in_progress", "complete"],
      plan_tier: ["trial", "studio", "teams"],
      subscription_status: ["active", "canceled", "past_due", "expired", "trialing"],
      team_role: ["owner", "editor", "viewer"],
      workspace_role: ["owner", "admin", "member"],
    },
  },
} as const;
