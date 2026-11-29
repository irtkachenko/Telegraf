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
    PostgrestVersion: "14.1"
  }
  graphql_public: {
    Tables: {
      [_ in never]: never
    }
    Views: {
      [_ in never]: never
    }
    Functions: {
      graphql: {
        Args: {
          extensions?: Json
          operationName?: string
          query?: string
          variables?: Json
        }
        Returns: Json
      }
    }
    Enums: {
      [_ in never]: never
    }
    CompositeTypes: {
      [_ in never]: never
    }
  }
  public: {
    Tables: {
      calls: {
        Row: {
          caller_id: string
          chat_id: string
          created_at: string
          ended_at: string | null
          id: string
          started_at: string | null
          status: string
          type: string
        }
        Insert: {
          caller_id: string
          chat_id: string
          created_at?: string
          ended_at?: string | null
          id?: string
          started_at?: string | null
          status?: string
          type?: string
        }
        Update: {
          caller_id?: string
          chat_id?: string
          created_at?: string
          ended_at?: string | null
          id?: string
          started_at?: string | null
          status?: string
          type?: string
        }
        Relationships: [
          {
            foreignKeyName: "calls_caller_id_fkey"
            columns: ["caller_id"]
            isOneToOne: false
            referencedRelation: "users"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "calls_chat_id_fkey"
            columns: ["chat_id"]
            isOneToOne: false
            referencedRelation: "chats"
            referencedColumns: ["id"]
          },
        ]
      }
      chats: {
        Row: {
          created_at: string
          id: string
          recipient_id: string | null
          recipient_last_read_id: string | null
          title: string
          updated_at: string | null
          user_id: string
          user_last_read_id: string | null
        }
        Insert: {
          created_at?: string
          id?: string
          recipient_id?: string | null
          recipient_last_read_id?: string | null
          title?: string
          updated_at?: string | null
          user_id: string
          user_last_read_id?: string | null
        }
        Update: {
          created_at?: string
          id?: string
          recipient_id?: string | null
          recipient_last_read_id?: string | null
          title?: string
          updated_at?: string | null
          user_id?: string
          user_last_read_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "chats_recipient_id_user_id_fk"
            columns: ["recipient_id"]
            isOneToOne: false
            referencedRelation: "users"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "chats_recipient_last_read_id_fkey"
            columns: ["recipient_last_read_id"]
            isOneToOne: false
            referencedRelation: "messages"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "chats_user_id_user_id_fk"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "users"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "chats_user_last_read_id_fkey"
            columns: ["user_last_read_id"]
            isOneToOne: false
            referencedRelation: "messages"
            referencedColumns: ["id"]
          },
        ]
      }
      devices: {
        Row: {
          created_at: string
          id: string
          identity_key: string | null
          last_seen_at: string
          name: string | null
          one_time_pre_key_count: number
          public_key_jwk: Json
          registration_id: number | null
          signed_pre_key: string | null
          signed_pre_key_created_at: string | null
          signed_pre_key_id: number | null
          signed_pre_key_signature: string | null
          user_id: string
        }
        Insert: {
          created_at?: string
          id?: string
          identity_key?: string | null
          last_seen_at?: string
          name?: string | null
          one_time_pre_key_count?: number
          public_key_jwk: Json
          registration_id?: number | null
          signed_pre_key?: string | null
          signed_pre_key_created_at?: string | null
          signed_pre_key_id?: number | null
          signed_pre_key_signature?: string | null
          user_id: string
        }
        Update: {
          created_at?: string
          id?: string
          identity_key?: string | null
          last_seen_at?: string
          name?: string | null
          one_time_pre_key_count?: number
          public_key_jwk?: Json
          registration_id?: number | null
          signed_pre_key?: string | null
          signed_pre_key_created_at?: string | null
          signed_pre_key_id?: number | null
          signed_pre_key_signature?: string | null
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "devices_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "users"
            referencedColumns: ["id"]
          },
        ]
      }
      e2ee_identity: {
        Row: {
          identity_key: string
          registration_id: number
          signed_prekey: string
          signed_prekey_id: number
          signed_prekey_signature: string
          updated_at: string
          user_id: string
        }
        Insert: {
          identity_key: string
          registration_id: number
          signed_prekey: string
          signed_prekey_id: number
          signed_prekey_signature: string
          updated_at?: string
          user_id: string
        }
        Update: {
          identity_key?: string
          registration_id?: number
          signed_prekey?: string
          signed_prekey_id?: number
          signed_prekey_signature?: string
          updated_at?: string
          user_id?: string
        }
        Relationships: []
      }
      e2ee_one_time_prekeys: {
        Row: {
          key_id: number
          public_key: string
          user_id: string
        }
        Insert: {
          key_id: number
          public_key: string
          user_id: string
        }
        Update: {
          key_id?: number
          public_key?: string
          user_id?: string
        }
        Relationships: []
      }
      messages: {
        Row: {
          attachments: Json
          chat_id: string
          ciphertext: string | null
          client_id: string | null
          content: string | null
          created_at: string
          e2ee_type: number | null
          encrypted_content: string | null
          encrypted_iv: string | null
          id: string
          is_encrypted: boolean
          message_keys: Json | null
          reply_to_id: string | null
          sender_device_id: string | null
          sender_device_public_key: Json | null
          sender_id: string
          updated_at: string | null
        }
        Insert: {
          attachments?: Json
          chat_id: string
          ciphertext?: string | null
          client_id?: string | null
          content?: string | null
          created_at?: string
          e2ee_type?: number | null
          encrypted_content?: string | null
          encrypted_iv?: string | null
          id?: string
          is_encrypted?: boolean
          message_keys?: Json | null
          reply_to_id?: string | null
          sender_device_id?: string | null
          sender_device_public_key?: Json | null
          sender_id: string
          updated_at?: string | null
        }
        Update: {
          attachments?: Json
          chat_id?: string
          ciphertext?: string | null
          client_id?: string | null
          content?: string | null
          created_at?: string
          e2ee_type?: number | null
          encrypted_content?: string | null
          encrypted_iv?: string | null
          id?: string
          is_encrypted?: boolean
          message_keys?: Json | null
          reply_to_id?: string | null
          sender_device_id?: string | null
          sender_device_public_key?: Json | null
          sender_id?: string
          updated_at?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "messages_chat_id_chats_id_fk"
            columns: ["chat_id"]
            isOneToOne: false
            referencedRelation: "chats"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "messages_reply_to_id_messages_id_fk"
            columns: ["reply_to_id"]
            isOneToOne: false
            referencedRelation: "messages"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "messages_sender_id_user_id_fk"
            columns: ["sender_id"]
            isOneToOne: false
            referencedRelation: "users"
            referencedColumns: ["id"]
          },
        ]
      }
      one_time_pre_keys: {
        Row: {
          consumed_at: string | null
          created_at: string
          device_id: string
          id: string
          pre_key: string
          pre_key_id: number
        }
        Insert: {
          consumed_at?: string | null
          created_at?: string
          device_id: string
          id?: string
          pre_key: string
          pre_key_id: number
        }
        Update: {
          consumed_at?: string | null
          created_at?: string
          device_id?: string
          id?: string
          pre_key?: string
          pre_key_id?: number
        }
        Relationships: [
          {
            foreignKeyName: "one_time_pre_keys_device_id_fkey"
            columns: ["device_id"]
            isOneToOne: false
            referencedRelation: "devices"
            referencedColumns: ["id"]
          },
        ]
      }
      public_keys: {
        Row: {
          created_at: string
          public_key_jwk: Json
          updated_at: string
          user_id: string
        }
        Insert: {
          created_at?: string
          public_key_jwk: Json
          updated_at?: string
          user_id: string
        }
        Update: {
          created_at?: string
          public_key_jwk?: Json
          updated_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "public_keys_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: true
            referencedRelation: "users"
            referencedColumns: ["id"]
          },
        ]
      }
      rate_limit_config: {
        Row: {
          action: string
          enabled: boolean
          max_count: number
          window_seconds: number
        }
        Insert: {
          action: string
          enabled?: boolean
          max_count: number
          window_seconds: number
        }
        Update: {
          action?: string
          enabled?: boolean
          max_count?: number
          window_seconds?: number
        }
        Relationships: []
      }
      rate_limits: {
        Row: {
          action: string
          count: number
          user_id: string
          window_seconds: number
          window_start: string
        }
        Insert: {
          action: string
          count?: number
          user_id: string
          window_seconds: number
          window_start: string
        }
        Update: {
          action?: string
          count?: number
          user_id?: string
          window_seconds?: number
          window_start?: string
        }
        Relationships: []
      }
      user_push_subscriptions: {
        Row: {
          id: string
          subscription: Json
          updated_at: string
          user_id: string
        }
        Insert: {
          id?: string
          subscription: Json
          updated_at?: string
          user_id: string
        }
        Update: {
          id?: string
          subscription?: Json
          updated_at?: string
          user_id?: string
        }
        Relationships: []
      }
      users: {
        Row: {
          created_at: string | null
          email: string
          emailVerified: string | null
          id: string
          image: string | null
          is_online: boolean | null
          last_seen: string | null
          name: string | null
          preferences: Json | null
          provider: string | null
          provider_id: string | null
          status: string | null
          status_message: string | null
          theme: string | null
          updated_at: string | null
        }
        Insert: {
          created_at?: string | null
          email: string
          emailVerified?: string | null
          id: string
          image?: string | null
          is_online?: boolean | null
          last_seen?: string | null
          name?: string | null
          preferences?: Json | null
          provider?: string | null
          provider_id?: string | null
          status?: string | null
          status_message?: string | null
          theme?: string | null
          updated_at?: string | null
        }
        Update: {
          created_at?: string | null
          email?: string
          emailVerified?: string | null
          id?: string
          image?: string | null
          is_online?: boolean | null
          last_seen?: string | null
          name?: string | null
          preferences?: Json | null
          provider?: string | null
          provider_id?: string | null
          status?: string | null
          status_message?: string | null
          theme?: string | null
          updated_at?: string | null
        }
        Relationships: []
      }
    }
    Views: {
      [_ in never]: never
    }
    Functions: {
      check_action_limit: {
        Args: {
          p_action: string
          p_max_count?: number
          p_seconds?: number
          p_u_id?: string
        }
        Returns: boolean
      }
      cleanup_rate_limits: { Args: never; Returns: undefined }
      delete_expired_assets: { Args: never; Returns: undefined }
      fetch_prekey_bundle: { Args: { target: string }; Returns: Json }
      rpc_create_call: {
        Args: { p_chat_id: string; p_type?: string }
        Returns: {
          caller_id: string
          chat_id: string
          created_at: string
          ended_at: string | null
          id: string
          started_at: string | null
          status: string
          type: string
        }
        SetofOptions: {
          from: "*"
          to: "calls"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      rpc_create_chat: {
        Args: { p_recipient_id: string }
        Returns: {
          created_at: string
          id: string
          recipient_id: string | null
          recipient_last_read_id: string | null
          title: string
          updated_at: string | null
          user_id: string
          user_last_read_id: string | null
        }
        SetofOptions: {
          from: "*"
          to: "chats"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      rpc_delete_message: { Args: { p_message_id: string }; Returns: string }
      rpc_delete_push_subscription: { Args: never; Returns: undefined }
      rpc_edit_message: {
        Args: { p_content: string; p_message_id: string }
        Returns: {
          attachments: Json
          chat_id: string
          ciphertext: string | null
          client_id: string | null
          content: string | null
          created_at: string
          e2ee_type: number | null
          encrypted_content: string | null
          encrypted_iv: string | null
          id: string
          is_encrypted: boolean
          message_keys: Json | null
          reply_to_id: string | null
          sender_device_id: string | null
          sender_device_public_key: Json | null
          sender_id: string
          updated_at: string | null
        }
        SetofOptions: {
          from: "*"
          to: "messages"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      rpc_get_one_time_pre_key_count: {
        Args: { p_device_id: string }
        Returns: number
      }
      rpc_get_public_key: { Args: { p_user_id: string }; Returns: Json }
      rpc_get_signal_bundle: { Args: { p_device_id: string }; Returns: Json }
      rpc_get_unread_message_count: { Args: never; Returns: number }
      rpc_mark_chat_as_read: {
        Args: { p_chat_id: string; p_message_id: string }
        Returns: undefined
      }
      rpc_refill_one_time_pre_keys: {
        Args: { p_device_id: string; p_one_time_pre_keys: Json }
        Returns: undefined
      }
      rpc_send_encrypted_message:
        | {
            Args: {
              p_attachments?: Json
              p_chat_id: string
              p_client_id?: string
              p_content?: string
              p_encrypted_content?: string
              p_encrypted_iv?: string
              p_reply_to_id?: string
            }
            Returns: {
              attachments: Json
              chat_id: string
              ciphertext: string | null
              client_id: string | null
              content: string | null
              created_at: string
              e2ee_type: number | null
              encrypted_content: string | null
              encrypted_iv: string | null
              id: string
              is_encrypted: boolean
              message_keys: Json | null
              reply_to_id: string | null
              sender_device_id: string | null
              sender_device_public_key: Json | null
              sender_id: string
              updated_at: string | null
            }
            SetofOptions: {
              from: "*"
              to: "messages"
              isOneToOne: true
              isSetofReturn: false
            }
          }
        | {
            Args: {
              p_attachments?: Json
              p_chat_id: string
              p_client_id?: string
              p_content?: string
              p_encrypted_content?: string
              p_encrypted_iv?: string
              p_message_keys?: Json
              p_reply_to_id?: string
              p_sender_device_id?: string
              p_sender_device_public_key?: Json
            }
            Returns: {
              attachments: Json
              chat_id: string
              ciphertext: string | null
              client_id: string | null
              content: string | null
              created_at: string
              e2ee_type: number | null
              encrypted_content: string | null
              encrypted_iv: string | null
              id: string
              is_encrypted: boolean
              message_keys: Json | null
              reply_to_id: string | null
              sender_device_id: string | null
              sender_device_public_key: Json | null
              sender_id: string
              updated_at: string | null
            }
            SetofOptions: {
              from: "*"
              to: "messages"
              isOneToOne: true
              isSetofReturn: false
            }
          }
      rpc_send_message: {
        Args: {
          p_attachments?: Json
          p_chat_id: string
          p_ciphertext?: string
          p_client_id?: string
          p_content?: string
          p_e2ee_type?: number
          p_id?: string
          p_is_encrypted?: boolean
          p_reply_to_id?: string
        }
        Returns: {
          attachments: Json
          chat_id: string
          ciphertext: string | null
          client_id: string | null
          content: string | null
          created_at: string
          e2ee_type: number | null
          encrypted_content: string | null
          encrypted_iv: string | null
          id: string
          is_encrypted: boolean
          message_keys: Json | null
          reply_to_id: string | null
          sender_device_id: string | null
          sender_device_public_key: Json | null
          sender_id: string
          updated_at: string | null
        }
        SetofOptions: {
          from: "*"
          to: "messages"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      rpc_update_call_status: {
        Args: {
          p_call_id: string
          p_ended_at?: string
          p_started_at?: string
          p_status: string
        }
        Returns: {
          caller_id: string
          chat_id: string
          created_at: string
          ended_at: string | null
          id: string
          started_at: string | null
          status: string
          type: string
        }
        SetofOptions: {
          from: "*"
          to: "calls"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      rpc_upsert_public_key: {
        Args: { p_public_key_jwk: Json }
        Returns: undefined
      }
      rpc_upsert_push_subscription: {
        Args: { p_subscription: Json }
        Returns: undefined
      }
      rpc_upsert_signal_device: {
        Args: {
          p_device_id: string
          p_identity_key: string
          p_one_time_pre_keys?: Json
          p_registration_id: number
          p_signed_pre_key: string
          p_signed_pre_key_id: number
          p_signed_pre_key_signature: string
        }
        Returns: undefined
      }
      search_users: {
        Args: { p_query: string }
        Returns: {
          email: string
          id: string
          image: string
          last_seen: string
          name: string
        }[]
      }
      update_last_seen: { Args: never; Returns: undefined }
    }
    Enums: {
      [_ in never]: never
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
  graphql_public: {
    Enums: {},
  },
  public: {
    Enums: {},
  },
} as const
