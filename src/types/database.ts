// Generated from supabase/migrations to match `supabase gen types typescript` output.
// Regenerate after changing the schema: `npm run gen:types`

export type Json =
  | string
  | number
  | boolean
  | null
  | { [key: string]: Json | undefined }
  | Json[]

export type Database = {
  __InternalSupabase: {
    PostgrestVersion: "12.2.3 (519615d)"
  }
  public: {
    Tables: {
      activities: {
        Row: {
          created_at: string
          id: string
          kind: Database["public"]["Enums"]["activity_kind"]
          lead_id: string
          text: string | null
        }
        Insert: {
          created_at?: string
          id?: string
          kind: Database["public"]["Enums"]["activity_kind"]
          lead_id: string
          text?: string | null
        }
        Update: {
          created_at?: string
          id?: string
          kind?: Database["public"]["Enums"]["activity_kind"]
          lead_id?: string
          text?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "activities_lead_id_fkey"
            columns: ["lead_id"]
            isOneToOne: false
            referencedRelation: "leads"
            referencedColumns: ["id"]
          },
        ]
      }
      directory_sources: {
        Row: {
          created_at: string
          domain: string
          enabled: boolean
          id: string
          name: string
          search_url_pattern: string | null
        }
        Insert: {
          created_at?: string
          domain: string
          enabled?: boolean
          id?: string
          name: string
          search_url_pattern?: string | null
        }
        Update: {
          created_at?: string
          domain?: string
          enabled?: boolean
          id?: string
          name?: string
          search_url_pattern?: string | null
        }
        Relationships: []
      }
      leads: {
        Row: {
          address: string | null
          bio: string | null
          cid: string | null
          created_at: string
          domain: string | null
          emails: string[]
          enriched_at: string | null
          enrichment_attempts: number
          enrichment_error: string | null
          enrichment_started_at: string | null
          enrichment_status: Database["public"]["Enums"]["enrichment_status"]
          first_search_id: string | null
          fts: unknown
          id: string
          kind: Database["public"]["Enums"]["lead_kind"]
          last_activity_at: string | null
          location: string | null
          maps_url: string | null
          name: string
          next_follow_up: string | null
          notes: string | null
          phone: string | null
          phone_normalized: string | null
          rating: number | null
          review_count: number | null
          socials: Json
          source_urls: string[]
          sources: string[]
          status: Database["public"]["Enums"]["lead_status"]
          type: string | null
          updated_at: string
          website: string | null
          dnc_reason: string | null
          do_not_contact: boolean
          email_quality: string
          primary_email: string | null
          qualified_at: string | null
          qualify_attempts: number
          qualify_category: string | null
          qualify_reason: string | null
          qualify_score: number | null
          qualify_signals: string[]
          qualify_size: string | null
          qualify_started_at: string | null
          qualify_status: Database["public"]["Enums"]["qualify_status"]
          site_text: string | null
          whatsapp: string | null
        }
        Insert: {
          address?: string | null
          bio?: string | null
          cid?: string | null
          created_at?: string
          domain?: string | null
          emails?: string[]
          enriched_at?: string | null
          enrichment_attempts?: number
          enrichment_error?: string | null
          enrichment_started_at?: string | null
          enrichment_status?: Database["public"]["Enums"]["enrichment_status"]
          first_search_id?: string | null
          id?: string
          kind?: Database["public"]["Enums"]["lead_kind"]
          last_activity_at?: string | null
          location?: string | null
          maps_url?: string | null
          name: string
          next_follow_up?: string | null
          notes?: string | null
          phone?: string | null
          phone_normalized?: string | null
          rating?: number | null
          review_count?: number | null
          socials?: Json
          source_urls?: string[]
          sources?: string[]
          status?: Database["public"]["Enums"]["lead_status"]
          type?: string | null
          updated_at?: string
          website?: string | null
          dnc_reason?: string | null
          do_not_contact?: boolean
          email_quality?: string
          primary_email?: string | null
          qualified_at?: string | null
          qualify_attempts?: number
          qualify_category?: string | null
          qualify_reason?: string | null
          qualify_score?: number | null
          qualify_signals?: string[]
          qualify_size?: string | null
          qualify_started_at?: string | null
          qualify_status?: Database["public"]["Enums"]["qualify_status"]
          site_text?: string | null
          whatsapp?: string | null
        }
        Update: {
          address?: string | null
          bio?: string | null
          cid?: string | null
          created_at?: string
          domain?: string | null
          emails?: string[]
          enriched_at?: string | null
          enrichment_attempts?: number
          enrichment_error?: string | null
          enrichment_started_at?: string | null
          enrichment_status?: Database["public"]["Enums"]["enrichment_status"]
          first_search_id?: string | null
          id?: string
          kind?: Database["public"]["Enums"]["lead_kind"]
          last_activity_at?: string | null
          location?: string | null
          maps_url?: string | null
          name?: string
          next_follow_up?: string | null
          notes?: string | null
          phone?: string | null
          phone_normalized?: string | null
          rating?: number | null
          review_count?: number | null
          socials?: Json
          source_urls?: string[]
          sources?: string[]
          status?: Database["public"]["Enums"]["lead_status"]
          type?: string | null
          updated_at?: string
          website?: string | null
          dnc_reason?: string | null
          do_not_contact?: boolean
          email_quality?: string
          primary_email?: string | null
          qualified_at?: string | null
          qualify_attempts?: number
          qualify_category?: string | null
          qualify_reason?: string | null
          qualify_score?: number | null
          qualify_signals?: string[]
          qualify_size?: string | null
          qualify_started_at?: string | null
          qualify_status?: Database["public"]["Enums"]["qualify_status"]
          site_text?: string | null
          whatsapp?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "leads_first_search_id_fkey"
            columns: ["first_search_id"]
            isOneToOne: false
            referencedRelation: "searches"
            referencedColumns: ["id"]
          },
        ]
      }
      list_leads: {
        Row: {
          added_at: string
          lead_id: string
          list_id: string
        }
        Insert: {
          added_at?: string
          lead_id: string
          list_id: string
        }
        Update: {
          added_at?: string
          lead_id?: string
          list_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "list_leads_lead_id_fkey"
            columns: ["lead_id"]
            isOneToOne: false
            referencedRelation: "leads"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "list_leads_list_id_fkey"
            columns: ["list_id"]
            isOneToOne: false
            referencedRelation: "lists"
            referencedColumns: ["id"]
          },
        ]
      }
      lists: {
        Row: {
          created_at: string
          id: string
          name: string
        }
        Insert: {
          created_at?: string
          id?: string
          name: string
        }
        Update: {
          created_at?: string
          id?: string
          name?: string
        }
        Relationships: []
      }
      outreach_items: {
        Row: {
          approved_at: string | null
          body: string | null
          channel: Database["public"]["Enums"]["outreach_channel"]
          created_at: string
          due_date: string
          id: string
          lead_id: string
          sent_at: string | null
          skipped_reason: string | null
          status: Database["public"]["Enums"]["outreach_status"]
          step: number
          subject: string | null
          updated_at: string
        }
        Insert: {
          approved_at?: string | null
          body?: string | null
          channel: Database["public"]["Enums"]["outreach_channel"]
          created_at?: string
          due_date?: string
          id?: string
          lead_id: string
          sent_at?: string | null
          skipped_reason?: string | null
          status?: Database["public"]["Enums"]["outreach_status"]
          step?: number
          subject?: string | null
          updated_at?: string
        }
        Update: {
          approved_at?: string | null
          body?: string | null
          channel?: Database["public"]["Enums"]["outreach_channel"]
          created_at?: string
          due_date?: string
          id?: string
          lead_id?: string
          sent_at?: string | null
          skipped_reason?: string | null
          status?: Database["public"]["Enums"]["outreach_status"]
          step?: number
          subject?: string | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "outreach_items_lead_id_fkey"
            columns: ["lead_id"]
            isOneToOne: false
            referencedRelation: "leads"
            referencedColumns: ["id"]
          },
        ]
      }
      saved_searches: {
        Row: {
          created_at: string
          filters: Json
          id: string
          name: string
        }
        Insert: {
          created_at?: string
          filters?: Json
          id?: string
          name: string
        }
        Update: {
          created_at?: string
          filters?: Json
          id?: string
          name?: string
        }
        Relationships: []
      }
      searches: {
        Row: {
          completed_at: string | null
          created_at: string
          credits_used: number
          depth: number
          errors: Json
          estimated_credits: number
          found_count: number
          id: string
          location: string
          new_lead_count: number
          sources: string[]
          status: string
          types: string[]
        }
        Insert: {
          completed_at?: string | null
          created_at?: string
          credits_used?: number
          depth?: number
          errors?: Json
          estimated_credits?: number
          found_count?: number
          id?: string
          location: string
          new_lead_count?: number
          sources?: string[]
          status?: string
          types?: string[]
        }
        Update: {
          completed_at?: string | null
          created_at?: string
          credits_used?: number
          depth?: number
          errors?: Json
          estimated_credits?: number
          found_count?: number
          id?: string
          location?: string
          new_lead_count?: number
          sources?: string[]
          status?: string
          types?: string[]
        }
        Relationships: []
      }
      serper_cache: {
        Row: {
          created_at: string
          endpoint: string
          id: string
          query: Json | null
          query_hash: string
          response: Json
        }
        Insert: {
          created_at?: string
          endpoint: string
          id?: string
          query?: Json | null
          query_hash: string
          response: Json
        }
        Update: {
          created_at?: string
          endpoint?: string
          id?: string
          query?: Json | null
          query_hash?: string
          response?: Json
        }
        Relationships: []
      }
      settings: {
        Row: {
          default_country_code: string
          dm_daily_cap: number
          email_daily_cap: number
          followup_days: number[]
          icp_text: string
          maybe_threshold: number
          qualify_threshold: number
          target_locations: string[]
          unsubscribe_line: string
          whatsapp_daily_cap: number
          id: number
          offer_text: string
          serper_gl: string
          templates: Json
          updated_at: string
        }
        Insert: {
          default_country_code?: string
          dm_daily_cap?: number
          email_daily_cap?: number
          followup_days?: number[]
          icp_text?: string
          maybe_threshold?: number
          qualify_threshold?: number
          target_locations?: string[]
          unsubscribe_line?: string
          whatsapp_daily_cap?: number
          id?: number
          offer_text?: string
          serper_gl?: string
          templates?: Json
          updated_at?: string
        }
        Update: {
          default_country_code?: string
          dm_daily_cap?: number
          email_daily_cap?: number
          followup_days?: number[]
          icp_text?: string
          maybe_threshold?: number
          qualify_threshold?: number
          target_locations?: string[]
          unsubscribe_line?: string
          whatsapp_daily_cap?: number
          id?: number
          offer_text?: string
          serper_gl?: string
          templates?: Json
          updated_at?: string
        }
        Relationships: []
      }
      suppressions: {
        Row: {
          created_at: string
          id: string
          kind: string
          reason: string | null
          value: string
        }
        Insert: {
          created_at?: string
          id?: string
          kind: string
          reason?: string | null
          value: string
        }
        Update: {
          created_at?: string
          id?: string
          kind?: string
          reason?: string | null
          value?: string
        }
        Relationships: []
      }
    }
    Views: {
      [_ in never]: never
    }
    Functions: {
      apply_lead_merge: {
        Args: { p: Json; p_id: string }
        Returns: undefined
      }
      claim_enrichment_batch: {
        Args: { p_limit?: number }
        Returns: Database["public"]["Tables"]["leads"]["Row"][]
        SetofOptions: {
          from: "*"
          to: "leads"
          isOneToOne: false
          isSetofReturn: true
        }
      }
      claim_qualify_batch: {
        Args: { p_limit?: number }
        Returns: Database["public"]["Tables"]["leads"]["Row"][]
        SetofOptions: {
          from: "*"
          to: "leads"
          isOneToOne: false
          isSetofReturn: true
        }
      }
      mark_outreach_sent: {
        Args: { p_item: string }
        Returns: Json
      }
      outreach_ready: {
        Args: { p_min_score?: number }
        Returns: Database["public"]["Tables"]["leads"]["Row"][]
        SetofOptions: {
          from: "*"
          to: "leads"
          isOneToOne: false
          isSetofReturn: true
        }
      }
      outreach_stats: {
        Args: never
        Returns: Json
      }
      qualify_counts: {
        Args: never
        Returns: Json
      }
      complete_enrichment: {
        Args: { p: Json; p_error?: string; p_id: string; p_ok: boolean }
        Returns: undefined
      }
      dashboard_stats: {
        Args: { p_days?: number }
        Returns: Json
      }
      enrichment_counts: {
        Args: never
        Returns: Json
      }
      find_lead_match: {
        Args: { p: Json }
        Returns: string
      }
      jsonb_text_array: {
        Args: { j: Json }
        Returns: string[]
      }
      lead_facets: {
        Args: { f?: Json }
        Returns: Json
      }
      merge_leads: {
        Args: { items: Json; p_search_id?: string }
        Returns: Json
      }
      merge_one_lead: {
        Args: { p: Json; p_search_id?: string }
        Returns: {
          is_new: boolean
          lead_id: string
        }[]
      }
      record_search_progress: {
        Args: {
          p_credits: number
          p_error?: Json
          p_found: number
          p_new: number
          p_search_id: string
        }
        Returns: undefined
      }
      search_leads: {
        Args: { f?: Json }
        Returns: Database["public"]["Tables"]["leads"]["Row"][]
        SetofOptions: {
          from: "*"
          to: "leads"
          isOneToOne: false
          isSetofReturn: true
        }
      }
    }
    Enums: {
      activity_kind: "call" | "email" | "whatsapp" | "dm" | "note" | "status_change"
      enrichment_status: "pending" | "processing" | "enriched" | "failed" | "skipped"
      lead_kind: "business" | "individual"
      lead_status: "new" | "contacted" | "replied" | "demo_booked" | "trial" | "won" | "lost"
      outreach_channel: "email" | "whatsapp" | "dm"
      outreach_status: "scheduled" | "draft" | "approved" | "sent" | "skipped" | "cancelled"
      qualify_status: "pending" | "processing" | "qualified" | "maybe" | "rejected"
    }
    CompositeTypes: {
      [_ in never]: never
    }
  }
}

type DatabaseWithoutInternals = Omit<Database, "__InternalSupabase">

type DefaultSchema = DatabaseWithoutInternals[Extract<keyof Database, "public">]

export type Tables<
  TableName extends keyof (DefaultSchema["Tables"] & DefaultSchema["Views"]),
> = (DefaultSchema["Tables"] & DefaultSchema["Views"])[TableName] extends {
  Row: infer R
}
  ? R
  : never

export type TablesInsert<TableName extends keyof DefaultSchema["Tables"]> =
  DefaultSchema["Tables"][TableName] extends { Insert: infer I } ? I : never

export type TablesUpdate<TableName extends keyof DefaultSchema["Tables"]> =
  DefaultSchema["Tables"][TableName] extends { Update: infer U } ? U : never

export type Enums<EnumName extends keyof DefaultSchema["Enums"]> =
  DefaultSchema["Enums"][EnumName]

export const Constants = {
  public: {
    Enums: {
      activity_kind: ["call", "email", "whatsapp", "dm", "note", "status_change"],
      enrichment_status: ["pending", "processing", "enriched", "failed", "skipped"],
      lead_kind: ["business", "individual"],
      lead_status: ["new", "contacted", "replied", "demo_booked", "trial", "won", "lost"],
      outreach_channel: ["email", "whatsapp", "dm"],
      outreach_status: ["scheduled", "draft", "approved", "sent", "skipped", "cancelled"],
      qualify_status: ["pending", "processing", "qualified", "maybe", "rejected"],
    },
  },
} as const
