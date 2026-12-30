export type Json =
  | string
  | number
  | boolean
  | null
  | { [key: string]: Json | undefined }
  | Json[];

export type Database = {
  graphql_public: {
    Tables: {
      [_ in never]: never;
    };
    Views: {
      [_ in never]: never;
    };
    Functions: {
      graphql: {
        Args: {
          extensions?: Json;
          operationName?: string;
          query?: string;
          variables?: Json;
        };
        Returns: Json;
      };
    };
    Enums: {
      [_ in never]: never;
    };
    CompositeTypes: {
      [_ in never]: never;
    };
  };
  public: {
    Tables: {
      airbnb_receivables: {
        Row: { id: string; org_id: string; ref_code: string; unit_id: string | null; stay_start: string; stay_end: string; currency: string; net_cents: number; gross_cents: number; fee_cents: number; expected_on: string | null; created_at: string; updated_at: string };
        Insert: { id?: string; org_id: string; ref_code: string; unit_id?: string | null; stay_start: string; stay_end: string; currency: string; net_cents: number; gross_cents: number; fee_cents: number; expected_on?: string | null; created_at?: string; updated_at?: string };
        Update: { id?: string; org_id?: string; ref_code?: string; unit_id?: string | null; stay_start?: string; stay_end?: string; currency?: string; net_cents?: number; gross_cents?: number; fee_cents?: number; expected_on?: string | null; created_at?: string; updated_at?: string };
        Relationships: [
          { foreignKeyName: "airbnb_receivables_org_id_fkey"; columns: ["org_id"]; isOneToOne: false; referencedRelation: "organizations"; referencedColumns: ["id"] },
          { foreignKeyName: "airbnb_receivables_unit_id_org_id_fkey"; columns: ["unit_id", "org_id"]; isOneToOne: false; referencedRelation: "units"; referencedColumns: ["id", "org_id"] }
        ];
      };
"house_guide_images": {
                  Row: {
                    "created_at": string,"id": string,"org_id": string,"storage_path": string
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"id": string,"org_id": string,"storage_path": string
                  }
                  Update: {
                    "created_at"?: string,"id"?: string,"org_id"?: string,"storage_path"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "house_guide_images_org_id_fkey"
      columns: ["org_id"]
isOneToOne: false
      referencedRelation: "organizations"
      referencedColumns: ["id"]
    }
                  ]
                },"house_guide_links": {
                  Row: {
                    "attempt_window": string,"created_at": string,"expires_at": string,"failed_attempts": number,"id": string,"label": string,"org_id": string,"password_hash": string,"revoked_at": string | null,"token_hash": string,"total_attempts": number,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "attempt_window"?: string,"created_at"?: string,"expires_at": string,"failed_attempts"?: number,"id"?: string,"label": string,"org_id": string,"password_hash": string,"revoked_at"?: string | null,"token_hash": string,"total_attempts"?: number,"updated_at"?: string
                  }
                  Update: {
                    "attempt_window"?: string,"created_at"?: string,"expires_at"?: string,"failed_attempts"?: number,"id"?: string,"label"?: string,"org_id"?: string,"password_hash"?: string,"revoked_at"?: string | null,"token_hash"?: string,"total_attempts"?: number,"updated_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "house_guide_links_org_id_fkey"
      columns: ["org_id"]
isOneToOne: false
      referencedRelation: "organizations"
      referencedColumns: ["id"]
    }
                  ]
                },"house_guides": {
                  Row: {
                    "created_at": string,"draft": NonNullable<Json>,"id": string,"org_id": string,"published": Json | null,"updated_at": string,"version": number
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"draft": NonNullable<Json>,"id"?: string,"org_id": string,"published"?: Json | null,"updated_at"?: string,"version"?: number
                  }
                  Update: {
                    "created_at"?: string,"draft"?: NonNullable<Json>,"id"?: string,"org_id"?: string,"published"?: Json | null,"updated_at"?: string,"version"?: number
                  }
                  Relationships: [
                    {
      foreignKeyName: "house_guides_org_id_fkey"
      columns: ["org_id"]
isOneToOne: true
      referencedRelation: "organizations"
      referencedColumns: ["id"]
    }
                  ]
                },"property_hero_media": {
                  Row: {
                    "created_at": string,"mode": string,"org_id": string,"updated_at": string,"video_path": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"mode"?: string,"org_id": string,"updated_at"?: string,"video_path"?: string | null
                  }
                  Update: {
                    "created_at"?: string,"mode"?: string,"org_id"?: string,"updated_at"?: string,"video_path"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "property_hero_media_org_id_fkey"
      columns: ["org_id"]
isOneToOne: true
      referencedRelation: "organizations"
      referencedColumns: ["id"]
    }
                  ]
                },
      amenities: {
        Row: {
          desc_en: string;
          desc_es: string;
          icon: string;
          id: string;
          org_id: string;
          property_id: string;
          sort_order: number;
          title_en: string;
          title_es: string;
        };
        ComputedFields: never;
        Insert: {
          desc_en?: string;
          desc_es?: string;
          icon?: string;
          id?: string;
          org_id: string;
          property_id: string;
          sort_order?: number;
          title_en: string;
          title_es: string;
        };
        Update: {
          desc_en?: string;
          desc_es?: string;
          icon?: string;
          id?: string;
          org_id?: string;
          property_id?: string;
          sort_order?: number;
          title_en?: string;
          title_es?: string;
        };
        Relationships: [
          {
            foreignKeyName: "amenities_org_id_fkey";
            columns: ["org_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "amenities_property_id_org_id_fkey";
            columns: ["property_id", "org_id"];
            isOneToOne: false;
            referencedRelation: "properties";
            referencedColumns: ["id", "org_id"];
          },
        ];
      };
      booking_email_events: {
        Row: {
          attempted_at: string | null;
          attempts: number;
          booking_id: string;
          created_at: string;
          event: string;
          first_attempt_at: string | null;
          id: string;
          org_id: string;
          outcome: string | null;
          payment_id: string | null;
          recipients: string[] | null;
          retry_after: string | null;
          updated_at: string;
        };
        ComputedFields: never;
        Insert: {
          attempted_at?: string | null;
          attempts?: number;
          booking_id: string;
          created_at?: string;
          event: string;
          first_attempt_at?: string | null;
          id?: string;
          org_id: string;
          outcome?: string | null;
          payment_id?: string | null;
          recipients?: string[] | null;
          retry_after?: string | null;
          updated_at?: string;
        };
        Update: {
          attempted_at?: string | null;
          attempts?: number;
          booking_id?: string;
          created_at?: string;
          event?: string;
          first_attempt_at?: string | null;
          id?: string;
          org_id?: string;
          outcome?: string | null;
          payment_id?: string | null;
          recipients?: string[] | null;
          retry_after?: string | null;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "booking_email_events_booking_id_org_id_fkey";
            columns: ["booking_id", "org_id"];
            isOneToOne: false;
            referencedRelation: "bookings";
            referencedColumns: ["id", "org_id"];
          },
          {
            foreignKeyName: "booking_email_events_org_id_fkey";
            columns: ["org_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "booking_email_events_payment_id_org_id_fkey";
            columns: ["payment_id", "org_id"];
            isOneToOne: false;
            referencedRelation: "payments";
            referencedColumns: ["id", "org_id"];
          },
        ];
      };
      bookings: {
        Row: {
          channel: Database["public"]["Enums"]["finance_channel"];
          channel_ref: string | null;
          cancel_reason: string | null;
          cancelled_at: string | null;
          check_in: string;
          check_out: string;
          confirmed_at: string | null;
          created_at: string;
          created_by: string | null;
          currency: Database["public"]["Enums"]["currency_code"];
          deposit_cents: number;
          email_lang: string;
          expires_at: string | null;
          guest_id: string | null;
          guest_name: string | null;
          guest_phone: string | null;
          guests: number;
          id: string;
          org_id: string;
          property_id: string;
          public_token: string;
          quote_id: string;
          quoted_total_cents: number | null;
          status: Database["public"]["Enums"]["booking_status"];
          total_cents: number;
          unit_id: string;
          updated_at: string;
        };
        ComputedFields: never;
        Insert: {
          channel?: Database["public"]["Enums"]["finance_channel"];
          channel_ref?: string | null;
          cancel_reason?: string | null;
          cancelled_at?: string | null;
          check_in: string;
          check_out: string;
          confirmed_at?: string | null;
          created_at?: string;
          created_by?: string | null;
          currency: Database["public"]["Enums"]["currency_code"];
          deposit_cents: number;
          email_lang?: string;
          expires_at?: string | null;
          guest_id?: string | null;
          guests: number;
          id?: string;
          org_id: string;
          property_id: string;
          public_token?: string;
          quote_id: string;
          quoted_total_cents?: number | null;
          status?: Database["public"]["Enums"]["booking_status"];
          total_cents: number;
          unit_id: string;
          updated_at?: string;
        };
        Update: {
          channel?: Database["public"]["Enums"]["finance_channel"];
          channel_ref?: string | null;
          cancel_reason?: string | null;
          cancelled_at?: string | null;
          check_in?: string;
          check_out?: string;
          confirmed_at?: string | null;
          created_at?: string;
          created_by?: string | null;
          currency?: Database["public"]["Enums"]["currency_code"];
          deposit_cents?: number;
          email_lang?: string;
          expires_at?: string | null;
          guest_id?: string | null;
          guest_name?: string | null;
          guest_phone?: string | null;
          guests?: number;
          id?: string;
          org_id?: string;
          property_id?: string;
          public_token?: string;
          quote_id?: string;
          quoted_total_cents?: number | null;
          status?: Database["public"]["Enums"]["booking_status"];
          total_cents?: number;
          unit_id?: string;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "bookings_guest_fkey";
            columns: ["guest_id", "org_id"];
            isOneToOne: false;
            referencedRelation: "guests";
            referencedColumns: ["id", "org_id"];
          },
          {
            foreignKeyName: "bookings_org_id_fkey";
            columns: ["org_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "bookings_quote_fkey";
            columns: ["quote_id", "org_id"];
            isOneToOne: false;
            referencedRelation: "quotes";
            referencedColumns: ["id", "org_id"];
          },
          {
            foreignKeyName: "bookings_unit_scope_fkey";
            columns: ["unit_id", "property_id", "org_id"];
            isOneToOne: false;
            referencedRelation: "units";
            referencedColumns: ["id", "property_id", "org_id"];
          },
        ];
      };
      calendar_blocks: {
        Row: {
          derived_from: string | null;
          is_echo: boolean;
          ical_blocked: boolean;
          block_reason: string | null;
          booking_id: string | null;
          created_at: string;
          expires_at: string | null;
          external_uid: string | null;
          feed_id: string | null;
          id: string;
          note: string | null;
          org_id: string;
          period: unknown;
          property_id: string;
          source: Database["public"]["Enums"]["calendar_block_source"];
          unit_id: string;
          updated_at: string;
        };
        ComputedFields: never;
        Insert: {
          derived_from?: string | null;
          is_echo?: boolean;
          ical_blocked?: boolean;
          block_reason?: string | null;
          booking_id?: string | null;
          created_at?: string;
          expires_at?: string | null;
          external_uid?: string | null;
          feed_id?: string | null;
          id?: string;
          note?: string | null;
          org_id: string;
          period: unknown;
          property_id: string;
          source: Database["public"]["Enums"]["calendar_block_source"];
          unit_id: string;
          updated_at?: string;
        };
        Update: {
          derived_from?: string | null;
          is_echo?: boolean;
          ical_blocked?: boolean;
          block_reason?: string | null;
          booking_id?: string | null;
          created_at?: string;
          expires_at?: string | null;
          external_uid?: string | null;
          feed_id?: string | null;
          id?: string;
          note?: string | null;
          org_id?: string;
          period?: unknown;
          property_id?: string;
          source?: Database["public"]["Enums"]["calendar_block_source"];
          unit_id?: string;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "calendar_blocks_feed_fkey";
            columns: ["feed_id", "unit_id"];
            isOneToOne: false;
            referencedRelation: "ical_feeds";
            referencedColumns: ["id", "unit_id"];
          },
          {
            foreignKeyName: "calendar_blocks_org_id_fkey";
            columns: ["org_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "calendar_blocks_unit_org_fkey";
            columns: ["unit_id", "org_id"];
            isOneToOne: false;
            referencedRelation: "units";
            referencedColumns: ["id", "org_id"];
          },
          {
            foreignKeyName: "calendar_blocks_unit_property_fkey";
            columns: ["unit_id", "property_id"];
            isOneToOne: false;
            referencedRelation: "units";
            referencedColumns: ["id", "property_id"];
          },
        ];
      };
      distances: {
        Row: {
          icon: string;
          id: string;
          org_id: string;
          place_en: string;
          place_es: string;
          property_id: string;
          sort_order: number;
          time_en: string;
          time_es: string;
        };
        ComputedFields: never;
        Insert: {
          icon?: string;
          id?: string;
          org_id: string;
          place_en: string;
          place_es: string;
          property_id: string;
          sort_order?: number;
          time_en: string;
          time_es: string;
        };
        Update: {
          icon?: string;
          id?: string;
          org_id?: string;
          place_en?: string;
          place_es?: string;
          property_id?: string;
          sort_order?: number;
          time_en?: string;
          time_es?: string;
        };
        Relationships: [
          {
            foreignKeyName: "distances_org_id_fkey";
            columns: ["org_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "distances_property_id_org_id_fkey";
            columns: ["property_id", "org_id"];
            isOneToOne: false;
            referencedRelation: "properties";
            referencedColumns: ["id", "org_id"];
          },
        ];
      };
      fees: {
        Row: {
          amount_cents: number;
          created_at: string;
          id: string;
          kind: Database["public"]["Enums"]["fee_kind"];
          name: string;
          org_id: string;
          property_id: string;
          unit_id: string;
          updated_at: string;
        };
        ComputedFields: never;
        Insert: {
          amount_cents: number;
          created_at?: string;
          id?: string;
          kind: Database["public"]["Enums"]["fee_kind"];
          name: string;
          org_id: string;
          property_id: string;
          unit_id: string;
          updated_at?: string;
        };
        Update: {
          amount_cents?: number;
          created_at?: string;
          id?: string;
          kind?: Database["public"]["Enums"]["fee_kind"];
          name?: string;
          org_id?: string;
          property_id?: string;
          unit_id?: string;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "fees_org_id_fkey";
            columns: ["org_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "fees_unit_scope_fkey";
            columns: ["unit_id", "property_id", "org_id"];
            isOneToOne: false;
            referencedRelation: "units";
            referencedColumns: ["id", "property_id", "org_id"];
          },
        ];
      };
      finance_categories: {
        Row: {
          archived: boolean;
          created_at: string;
          id: string;
          kind: Database["public"]["Enums"]["finance_kind"];
          name: string;
          org_id: string;
          sort_order: number;
          system_key: string | null;
        };
        ComputedFields: never;
        Insert: {
          archived?: boolean;
          created_at?: string;
          id?: string;
          kind: Database["public"]["Enums"]["finance_kind"];
          name: string;
          org_id: string;
          sort_order?: number;
          system_key?: string | null;
        };
        Update: {
          archived?: boolean;
          created_at?: string;
          id?: string;
          kind?: Database["public"]["Enums"]["finance_kind"];
          name?: string;
          org_id?: string;
          sort_order?: number;
          system_key?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: "finance_categories_org_id_fkey";
            columns: ["org_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
        ];
      };
      finance_entries: {
        Row: {
          amount_cents: number;
          amount_pen_cents: number | null;
          category_id: string;
          channel: Database["public"]["Enums"]["finance_channel"] | null;
          counterparty: string | null;
          created_at: string;
          created_by: string | null;
          currency: Database["public"]["Enums"]["currency_code"];
          external_ref: string | null;
          fx_rate_pen: number | null;
          guests: number | null;
          id: string;
          kind: Database["public"]["Enums"]["finance_kind"];
          note: string | null;
          occurred_on: string;
          org_id: string;
          payment_method:
            Database["public"]["Enums"]["finance_payment_method"] | null;
          receipt_path: string | null;
          related_entry_id: string | null;
          source: Database["public"]["Enums"]["finance_source"];
          stay_end: string | null;
          stay_start: string | null;
          unit_id: string | null;
          updated_at: string;
        };
        ComputedFields: never;
        Insert: {
          amount_cents: number;
          amount_pen_cents?: never;
          category_id: string;
          channel?: Database["public"]["Enums"]["finance_channel"] | null;
          counterparty?: string | null;
          created_at?: string;
          created_by?: string | null;
          currency: Database["public"]["Enums"]["currency_code"];
          external_ref?: string | null;
          fx_rate_pen?: number | null;
          guests?: number | null;
          id?: string;
          kind: Database["public"]["Enums"]["finance_kind"];
          note?: string | null;
          occurred_on: string;
          org_id: string;
          payment_method?:
            Database["public"]["Enums"]["finance_payment_method"] | null;
          receipt_path?: string | null;
          related_entry_id?: string | null;
          source?: Database["public"]["Enums"]["finance_source"];
          stay_end?: string | null;
          stay_start?: string | null;
          unit_id?: string | null;
          updated_at?: string;
        };
        Update: {
          amount_cents?: number;
          amount_pen_cents?: never;
          category_id?: string;
          channel?: Database["public"]["Enums"]["finance_channel"] | null;
          counterparty?: string | null;
          created_at?: string;
          created_by?: string | null;
          currency?: Database["public"]["Enums"]["currency_code"];
          external_ref?: string | null;
          fx_rate_pen?: number | null;
          guests?: number | null;
          id?: string;
          kind?: Database["public"]["Enums"]["finance_kind"];
          note?: string | null;
          occurred_on?: string;
          org_id?: string;
          payment_method?:
            Database["public"]["Enums"]["finance_payment_method"] | null;
          receipt_path?: string | null;
          related_entry_id?: string | null;
          source?: Database["public"]["Enums"]["finance_source"];
          stay_end?: string | null;
          stay_start?: string | null;
          unit_id?: string | null;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "finance_entries_category_fkey";
            columns: ["category_id", "org_id", "kind"];
            isOneToOne: false;
            referencedRelation: "finance_categories";
            referencedColumns: ["id", "org_id", "kind"];
          },
          {
            foreignKeyName: "finance_entries_org_id_fkey";
            columns: ["org_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "finance_entries_related_fkey";
            columns: ["related_entry_id", "org_id"];
            isOneToOne: false;
            referencedRelation: "finance_entries";
            referencedColumns: ["id", "org_id"];
          },
          {
            foreignKeyName: "finance_entries_unit_fkey";
            columns: ["unit_id", "org_id"];
            isOneToOne: false;
            referencedRelation: "units";
            referencedColumns: ["id", "org_id"];
          },
        ];
      };
      finance_recurring: {
        Row: {
          active: boolean;
          category_id: string;
          counterparty: string | null;
          created_at: string;
          currency: Database["public"]["Enums"]["currency_code"];
          day_of_month: number;
          estimated_cents: number;
          id: string;
          kind: Database["public"]["Enums"]["finance_kind"];
          name: string;
          org_id: string;
          payment_method:
            Database["public"]["Enums"]["finance_payment_method"] | null;
          starts_month: string;
          unit_id: string | null;
          updated_at: string;
        };
        ComputedFields: never;
        Insert: {
          active?: boolean;
          category_id: string;
          counterparty?: string | null;
          created_at?: string;
          currency: Database["public"]["Enums"]["currency_code"];
          day_of_month: number;
          estimated_cents: number;
          id?: string;
          kind?: Database["public"]["Enums"]["finance_kind"];
          name: string;
          org_id: string;
          payment_method?:
            Database["public"]["Enums"]["finance_payment_method"] | null;
          starts_month?: string;
          unit_id?: string | null;
          updated_at?: string;
        };
        Update: {
          active?: boolean;
          category_id?: string;
          counterparty?: string | null;
          created_at?: string;
          currency?: Database["public"]["Enums"]["currency_code"];
          day_of_month?: number;
          estimated_cents?: number;
          id?: string;
          kind?: Database["public"]["Enums"]["finance_kind"];
          name?: string;
          org_id?: string;
          payment_method?:
            Database["public"]["Enums"]["finance_payment_method"] | null;
          starts_month?: string;
          unit_id?: string | null;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "finance_recurring_category_fkey";
            columns: ["category_id", "org_id", "kind"];
            isOneToOne: false;
            referencedRelation: "finance_categories";
            referencedColumns: ["id", "org_id", "kind"];
          },
          {
            foreignKeyName: "finance_recurring_org_id_fkey";
            columns: ["org_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "finance_recurring_unit_fkey";
            columns: ["unit_id", "org_id"];
            isOneToOne: false;
            referencedRelation: "units";
            referencedColumns: ["id", "org_id"];
          },
        ];
      };
      finance_recurring_runs: {
        Row: {
          created_at: string;
          entry_id: string;
          month: string;
          org_id: string;
          recurring_id: string;
        };
        ComputedFields: never;
        Insert: {
          created_at?: string;
          entry_id: string;
          month: string;
          org_id: string;
          recurring_id: string;
        };
        Update: {
          created_at?: string;
          entry_id?: string;
          month?: string;
          org_id?: string;
          recurring_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "finance_recurring_runs_entry_fkey";
            columns: ["entry_id", "org_id"];
            isOneToOne: false;
            referencedRelation: "finance_entries";
            referencedColumns: ["id", "org_id"];
          },
          {
            foreignKeyName: "finance_recurring_runs_recurring_fkey";
            columns: ["recurring_id", "org_id"];
            isOneToOne: false;
            referencedRelation: "finance_recurring";
            referencedColumns: ["id", "org_id"];
          },
        ];
      };
      finance_unit_settings: {
        Row: {
          cleaning_cost_cents: number | null;
          org_id: string;
          unit_id: string;
          updated_at: string;
        };
        ComputedFields: never;
        Insert: {
          cleaning_cost_cents?: number | null;
          org_id: string;
          unit_id: string;
          updated_at?: string;
        };
        Update: {
          cleaning_cost_cents?: number | null;
          org_id?: string;
          unit_id?: string;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "finance_unit_settings_org_id_fkey";
            columns: ["org_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "finance_unit_settings_unit_fkey";
            columns: ["unit_id", "org_id"];
            isOneToOne: false;
            referencedRelation: "units";
            referencedColumns: ["id", "org_id"];
          },
        ];
      };
      guests: {
        Row: {
          created_at: string;
          email: string;
          id: string;
          name: string;
          org_id: string;
          phone: string | null;
          updated_at: string;
        };
        ComputedFields: never;
        Insert: {
          created_at?: string;
          email: string;
          id?: string;
          name: string;
          org_id: string;
          phone?: string | null;
          updated_at?: string;
        };
        Update: {
          created_at?: string;
          email?: string;
          id?: string;
          name?: string;
          org_id?: string;
          phone?: string | null;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "guests_org_id_fkey";
            columns: ["org_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
        ];
      };
      ical_alerts: {
        Row: {
          claim_id: string;
          claimed_at: string;
          dedupe_key: string;
          feed_id: string;
          id: string;
          kind: string;
          org_id: string;
          sent_at: string | null;
        };
        ComputedFields: never;
        Insert: {
          claim_id: string;
          claimed_at?: string;
          dedupe_key: string;
          feed_id: string;
          id?: string;
          kind: string;
          org_id: string;
          sent_at?: string | null;
        };
        Update: {
          claim_id?: string;
          claimed_at?: string;
          dedupe_key?: string;
          feed_id?: string;
          id?: string;
          kind?: string;
          org_id?: string;
          sent_at?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: "ical_alerts_feed_id_org_id_fkey";
            columns: ["feed_id", "org_id"];
            isOneToOne: false;
            referencedRelation: "ical_feeds";
            referencedColumns: ["id", "org_id"];
          },
          {
            foreignKeyName: "ical_alerts_org_id_fkey";
            columns: ["org_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
        ];
      };
      ical_feeds: {
        Row: {
          channel: Database["public"]["Enums"]["ical_channel"];
          created_at: string;
          export_token: string;
          failing_since: string | null;
          id: string;
          import_url: string | null;
          last_attempt_at: string | null;
          last_error: string | null;
          last_synced_at: string | null;
          org_id: string;
          sync_started_at: string | null;
          sync_token: string | null;
          unit_id: string;
          updated_at: string;
        };
        ComputedFields: never;
        Insert: {
          channel: Database["public"]["Enums"]["ical_channel"];
          created_at?: string;
          export_token?: string;
          failing_since?: string | null;
          id?: string;
          import_url?: string | null;
          last_attempt_at?: string | null;
          last_error?: string | null;
          last_synced_at?: string | null;
          org_id: string;
          sync_started_at?: string | null;
          sync_token?: string | null;
          unit_id: string;
          updated_at?: string;
        };
        Update: {
          channel?: Database["public"]["Enums"]["ical_channel"];
          created_at?: string;
          export_token?: string;
          failing_since?: string | null;
          id?: string;
          import_url?: string | null;
          last_attempt_at?: string | null;
          last_error?: string | null;
          last_synced_at?: string | null;
          org_id?: string;
          sync_started_at?: string | null;
          sync_token?: string | null;
          unit_id?: string;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "ical_feeds_org_id_fkey";
            columns: ["org_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "ical_feeds_unit_fkey";
            columns: ["unit_id", "org_id"];
            isOneToOne: false;
            referencedRelation: "units";
            referencedColumns: ["id", "org_id"];
          },
        ];
      };
      inventory_item_costs: {
        Row: {
          created_at: string;
          currency: string;
          item_id: string;
          org_id: string;
          replacement_cents: number;
          updated_at: string;
        };
        ComputedFields: never;
        Insert: {
          created_at?: string;
          currency: string;
          item_id: string;
          org_id: string;
          replacement_cents: number;
          updated_at?: string;
        };
        Update: {
          created_at?: string;
          currency?: string;
          item_id?: string;
          org_id?: string;
          replacement_cents?: number;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "inventory_item_costs_item_fkey";
            columns: ["item_id", "org_id"];
            isOneToOne: false;
            referencedRelation: "inventory_items";
            referencedColumns: ["id", "org_id"];
          },
          {
            foreignKeyName: "inventory_item_costs_org_id_fkey";
            columns: ["org_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
        ];
      };
      inventory_items: {
        Row: {
          category: string;
          consumable: boolean;
          created_at: string;
          guest_visible: boolean;
          id: string;
          name_en: string;
          name_es: string;
          note: string;
          org_id: string;
          property_id: string;
          quantity: number;
          sort_order: number;
          space_id: string | null;
          unit_id: string | null;
          updated_at: string;
        };
        ComputedFields: never;
        Insert: {
          category?: string;
          consumable?: boolean;
          created_at?: string;
          guest_visible?: boolean;
          id?: string;
          name_en?: string;
          name_es: string;
          note?: string;
          org_id: string;
          property_id: string;
          quantity?: number;
          sort_order?: number;
          space_id?: string | null;
          unit_id?: string | null;
          updated_at?: string;
        };
        Update: {
          category?: string;
          consumable?: boolean;
          created_at?: string;
          guest_visible?: boolean;
          id?: string;
          name_en?: string;
          name_es?: string;
          note?: string;
          org_id?: string;
          property_id?: string;
          quantity?: number;
          sort_order?: number;
          space_id?: string | null;
          unit_id?: string | null;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "inventory_items_org_id_fkey";
            columns: ["org_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "inventory_items_property_org_fkey";
            columns: ["property_id", "org_id"];
            isOneToOne: false;
            referencedRelation: "properties";
            referencedColumns: ["id", "org_id"];
          },
          {
            foreignKeyName: "inventory_items_space_property_fkey";
            columns: ["space_id", "property_id"];
            isOneToOne: false;
            referencedRelation: "spaces";
            referencedColumns: ["id", "property_id"];
          },
          {
            foreignKeyName: "inventory_items_unit_property_fkey";
            columns: ["unit_id", "property_id"];
            isOneToOne: false;
            referencedRelation: "units";
            referencedColumns: ["id", "property_id"];
          },
        ];
      };
      memberships: {
        Row: {
          created_at: string;
          org_id: string;
          role: Database["public"]["Enums"]["membership_role"];
          user_id: string;
        };
        ComputedFields: never;
        Insert: {
          created_at?: string;
          org_id: string;
          role?: Database["public"]["Enums"]["membership_role"];
          user_id: string;
        };
        Update: {
          created_at?: string;
          org_id?: string;
          role?: Database["public"]["Enums"]["membership_role"];
          user_id?: string;
        };
        Relationships: [
          {
            foreignKeyName: "memberships_org_id_fkey";
            columns: ["org_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
        ];
      };
      organizations: {
        Row: {
          created_at: string;
          id: string;
          name: string;
        };
        ComputedFields: never;
        Insert: {
          created_at?: string;
          id?: string;
          name: string;
        };
        Update: {
          created_at?: string;
          id?: string;
          name?: string;
        };
        Relationships: [];
      };
      payments: {
        Row: {
          amount_cents: number;
          booking_id: string;
          created_at: string;
          currency: Database["public"]["Enums"]["currency_code"];
          id: string;
          method: Database["public"]["Enums"]["payment_method"];
          org_id: string;
          reference: string | null;
          reject_reason: string | null;
          reviewed_at: string | null;
          reviewed_by: string | null;
          status: Database["public"]["Enums"]["payment_status"];
          updated_at: string;
          voucher_path: string | null;
        };
        ComputedFields: never;
        Insert: {
          amount_cents: number;
          booking_id: string;
          created_at?: string;
          currency: Database["public"]["Enums"]["currency_code"];
          id?: string;
          method: Database["public"]["Enums"]["payment_method"];
          org_id: string;
          reference?: string | null;
          reject_reason?: string | null;
          reviewed_at?: string | null;
          reviewed_by?: string | null;
          status?: Database["public"]["Enums"]["payment_status"];
          updated_at?: string;
          voucher_path?: string | null;
        };
        Update: {
          amount_cents?: number;
          booking_id?: string;
          created_at?: string;
          currency?: Database["public"]["Enums"]["currency_code"];
          id?: string;
          method?: Database["public"]["Enums"]["payment_method"];
          org_id?: string;
          reference?: string | null;
          reject_reason?: string | null;
          reviewed_at?: string | null;
          reviewed_by?: string | null;
          status?: Database["public"]["Enums"]["payment_status"];
          updated_at?: string;
          voucher_path?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: "payments_booking_fkey";
            columns: ["booking_id", "org_id", "currency"];
            isOneToOne: false;
            referencedRelation: "bookings";
            referencedColumns: ["id", "org_id", "currency"];
          },
          {
            foreignKeyName: "payments_org_id_fkey";
            columns: ["org_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
        ];
      };
      photos: {
        Row: {
          id: string;
          org_id: string;
          property_id: string;
          role: Database["public"]["Enums"]["photo_role"];
          sort_order: number;
          space_id: string | null;
          storage_path: string;
        };
        ComputedFields: never;
        Insert: {
          id?: string;
          org_id: string;
          property_id: string;
          role: Database["public"]["Enums"]["photo_role"];
          sort_order?: number;
          space_id?: string | null;
          storage_path: string;
        };
        Update: {
          id?: string;
          org_id?: string;
          property_id?: string;
          role?: Database["public"]["Enums"]["photo_role"];
          sort_order?: number;
          space_id?: string | null;
          storage_path?: string;
        };
        Relationships: [
          {
            foreignKeyName: "photos_org_id_fkey";
            columns: ["org_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "photos_property_id_org_id_fkey";
            columns: ["property_id", "org_id"];
            isOneToOne: false;
            referencedRelation: "properties";
            referencedColumns: ["id", "org_id"];
          },
          {
            foreignKeyName: "photos_space_id_property_id_fkey";
            columns: ["space_id", "property_id"];
            isOneToOne: false;
            referencedRelation: "spaces";
            referencedColumns: ["id", "property_id"];
          },
        ];
      };
      properties: {
        Row: {
          address_country: string;
          address_locality: string;
          address_region: string;
          airbnb_url: string;
          booking_hold_minutes: number;
          content: NonNullable<Json>;
          created_at: string;
          currency: Database["public"]["Enums"]["currency_code"];
          custom_domain: string | null;
          deposit_percent: number;
          email: string;
          exclusive_occupancy: boolean;
          id: string;
          latitude: number | null;
          logo_path: string | null;
          longitude: number | null;
          maps_url: string;
          meta_description_en: string;
          meta_description_es: string;
          meta_keywords_en: string[];
          meta_keywords_es: string[];
          meta_title_en: string;
          meta_title_es: string;
          name: string;
          org_id: string;
          pets_allowed: boolean;
          price_range: string;
          published: boolean;
          site_url: string;
          slug: string;
          star_rating: number | null;
          subdomain: string;
          theme: NonNullable<Json>;
          whatsapp_message_en: string;
          whatsapp_message_es: string;
          whatsapp_number: string;
        };
        ComputedFields: never;
        Insert: {
          address_country?: string;
          address_locality?: string;
          address_region?: string;
          airbnb_url?: string;
          booking_hold_minutes?: number;
          content?: NonNullable<Json>;
          created_at?: string;
          currency?: Database["public"]["Enums"]["currency_code"];
          custom_domain?: string | null;
          deposit_percent?: number;
          email?: string;
          exclusive_occupancy?: boolean;
          id?: string;
          latitude?: number | null;
          logo_path?: string | null;
          longitude?: number | null;
          maps_url?: string;
          meta_description_en?: string;
          meta_description_es?: string;
          meta_keywords_en?: string[];
          meta_keywords_es?: string[];
          meta_title_en?: string;
          meta_title_es?: string;
          name: string;
          org_id: string;
          pets_allowed?: boolean;
          price_range?: string;
          published?: boolean;
          site_url?: string;
          slug: string;
          star_rating?: number | null;
          subdomain: string;
          theme?: NonNullable<Json>;
          whatsapp_message_en?: string;
          whatsapp_message_es?: string;
          whatsapp_number: string;
        };
        Update: {
          address_country?: string;
          address_locality?: string;
          address_region?: string;
          airbnb_url?: string;
          booking_hold_minutes?: number;
          content?: NonNullable<Json>;
          created_at?: string;
          currency?: Database["public"]["Enums"]["currency_code"];
          custom_domain?: string | null;
          deposit_percent?: number;
          email?: string;
          exclusive_occupancy?: boolean;
          id?: string;
          latitude?: number | null;
          logo_path?: string | null;
          longitude?: number | null;
          maps_url?: string;
          meta_description_en?: string;
          meta_description_es?: string;
          meta_keywords_en?: string[];
          meta_keywords_es?: string[];
          meta_title_en?: string;
          meta_title_es?: string;
          name?: string;
          org_id?: string;
          pets_allowed?: boolean;
          price_range?: string;
          published?: boolean;
          site_url?: string;
          slug?: string;
          star_rating?: number | null;
          subdomain?: string;
          theme?: NonNullable<Json>;
          whatsapp_message_en?: string;
          whatsapp_message_es?: string;
          whatsapp_number?: string;
        };
        Relationships: [
          {
            foreignKeyName: "properties_org_id_fkey";
            columns: ["org_id"];
            isOneToOne: true;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
        ];
      };
      property_payment_accounts: {
        Row: {
          account_number: string | null;
          active: boolean;
          bank_name: string | null;
          cci: string | null;
          created_at: string;
          currency: Database["public"]["Enums"]["currency_code"];
          holder_name: string;
          id: string;
          instructions: string | null;
          kind: Database["public"]["Enums"]["payment_account_kind"];
          org_id: string;
          phone: string | null;
          property_id: string;
          sort_order: number;
          updated_at: string;
        };
        ComputedFields: never;
        Insert: {
          account_number?: string | null;
          active?: boolean;
          bank_name?: string | null;
          cci?: string | null;
          created_at?: string;
          currency?: Database["public"]["Enums"]["currency_code"];
          holder_name: string;
          id?: string;
          instructions?: string | null;
          kind: Database["public"]["Enums"]["payment_account_kind"];
          org_id: string;
          phone?: string | null;
          property_id: string;
          sort_order?: number;
          updated_at?: string;
        };
        Update: {
          account_number?: string | null;
          active?: boolean;
          bank_name?: string | null;
          cci?: string | null;
          created_at?: string;
          currency?: Database["public"]["Enums"]["currency_code"];
          holder_name?: string;
          id?: string;
          instructions?: string | null;
          kind?: Database["public"]["Enums"]["payment_account_kind"];
          org_id?: string;
          phone?: string | null;
          property_id?: string;
          sort_order?: number;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "property_payment_accounts_org_id_fkey";
            columns: ["org_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "property_payment_accounts_property_fkey";
            columns: ["property_id", "org_id"];
            isOneToOne: false;
            referencedRelation: "properties";
            referencedColumns: ["id", "org_id"];
          },
        ];
      };
      quotes: {
        Row: {
          breakdown: NonNullable<Json>;
          check_in: string;
          check_out: string;
          created_at: string;
          created_by: string | null;
          currency: Database["public"]["Enums"]["currency_code"];
          deposit_cents: number;
          expires_at: string;
          guests: number;
          is_public: boolean;
          id: string;
          org_id: string;
          property_id: string;
          token: string;
          total_cents: number;
          unit_id: string;
          updated_at: string;
        };
        ComputedFields: never;
        Insert: {
          breakdown?: NonNullable<Json>;
          check_in: string;
          check_out: string;
          created_at?: string;
          created_by?: string | null;
          currency: Database["public"]["Enums"]["currency_code"];
          deposit_cents: number;
          expires_at: string;
          guests: number;
          is_public?: boolean;
          id?: string;
          org_id: string;
          property_id: string;
          token: string;
          total_cents: number;
          unit_id: string;
          updated_at?: string;
        };
        Update: {
          breakdown?: NonNullable<Json>;
          check_in?: string;
          check_out?: string;
          created_at?: string;
          created_by?: string | null;
          currency?: Database["public"]["Enums"]["currency_code"];
          deposit_cents?: number;
          expires_at?: string;
          guests?: number;
          is_public?: boolean;
          id?: string;
          org_id?: string;
          property_id?: string;
          token?: string;
          total_cents?: number;
          unit_id?: string;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "quotes_org_id_fkey";
            columns: ["org_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "quotes_unit_scope_fkey";
            columns: ["unit_id", "property_id", "org_id"];
            isOneToOne: false;
            referencedRelation: "units";
            referencedColumns: ["id", "property_id", "org_id"];
          },
        ];
      };
      rate_tiers: {
        Row: {
          from_en: string;
          from_es: string;
          id: string;
          org_id: string;
          period_en: string;
          period_es: string;
          property_id: string;
          season_en: string;
          season_es: string;
          sort_order: number;
          tag_en: string;
          tag_es: string;
        };
        ComputedFields: never;
        Insert: {
          from_en: string;
          from_es: string;
          id?: string;
          org_id: string;
          period_en?: string;
          period_es?: string;
          property_id: string;
          season_en: string;
          season_es: string;
          sort_order?: number;
          tag_en?: string;
          tag_es?: string;
        };
        Update: {
          from_en?: string;
          from_es?: string;
          id?: string;
          org_id?: string;
          period_en?: string;
          period_es?: string;
          property_id?: string;
          season_en?: string;
          season_es?: string;
          sort_order?: number;
          tag_en?: string;
          tag_es?: string;
        };
        Relationships: [
          {
            foreignKeyName: "rate_tiers_org_id_fkey";
            columns: ["org_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "rate_tiers_property_id_org_id_fkey";
            columns: ["property_id", "org_id"];
            isOneToOne: false;
            referencedRelation: "properties";
            referencedColumns: ["id", "org_id"];
          },
        ];
      };
      seasons: {
        Row: {
          is_special: boolean;
          public_name_en: string;
          public_name_es: string;
          created_at: string;
          end_date: string;
          id: string;
          name: string;
          org_id: string;
          priority: number;
          property_id: string;
          start_date: string;
          updated_at: string;
        };
        ComputedFields: never;
        Insert: {
          is_special?: boolean;
          public_name_en?: string;
          public_name_es?: string;
          created_at?: string;
          end_date: string;
          id?: string;
          name: string;
          org_id: string;
          priority?: number;
          property_id: string;
          start_date: string;
          updated_at?: string;
        };
        Update: {
          is_special?: boolean;
          public_name_en?: string;
          public_name_es?: string;
          created_at?: string;
          end_date?: string;
          id?: string;
          name?: string;
          org_id?: string;
          priority?: number;
          property_id?: string;
          start_date?: string;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "seasons_org_id_fkey";
            columns: ["org_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "seasons_property_org_fkey";
            columns: ["property_id", "org_id"];
            isOneToOne: false;
            referencedRelation: "properties";
            referencedColumns: ["id", "org_id"];
          },
        ];
      };
      spaces: {
        Row: {
          unit_id: string | null;
          badge_en: string | null;
          badge_es: string | null;
          capacity: string | null;
          category: Database["public"]["Enums"]["space_category"];
          desc_en: string;
          desc_es: string;
          icon: string;
          id: string;
          key: string;
          label_en: string;
          label_es: string;
          org_id: string;
          property_id: string;
          sort_order: number;
        };
        ComputedFields: never;
        Insert: {
          unit_id?: string | null;
          badge_en?: string | null;
          badge_es?: string | null;
          capacity?: string | null;
          category: Database["public"]["Enums"]["space_category"];
          desc_en?: string;
          desc_es?: string;
          icon?: string;
          id?: string;
          key: string;
          label_en: string;
          label_es: string;
          org_id: string;
          property_id: string;
          sort_order?: number;
        };
        Update: {
          unit_id?: string | null;
          badge_en?: string | null;
          badge_es?: string | null;
          capacity?: string | null;
          category?: Database["public"]["Enums"]["space_category"];
          desc_en?: string;
          desc_es?: string;
          icon?: string;
          id?: string;
          key?: string;
          label_en?: string;
          label_es?: string;
          org_id?: string;
          property_id?: string;
          sort_order?: number;
        };
        Relationships: [
          {
            foreignKeyName: "spaces_org_id_fkey";
            columns: ["org_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "spaces_property_id_org_id_fkey";
            columns: ["property_id", "org_id"];
            isOneToOne: false;
            referencedRelation: "properties";
            referencedColumns: ["id", "org_id"];
          },
        ];
      };
      ical_conflict_dismissals: {
        Row: {
          dismissed_by: string | null;
          created_at: string;
          external_uid: string;
          feed_id: string;
          id: string;
          org_id: string;
          period: unknown;
        };
        ComputedFields: never;
        Insert: {
          dismissed_by?: string | null;
          created_at?: string;
          external_uid: string;
          feed_id: string;
          id?: string;
          org_id: string;
          period: unknown;
        };
        Update: {
          dismissed_by?: string | null;
          created_at?: string;
          external_uid?: string;
          feed_id?: string;
          id?: string;
          org_id?: string;
          period?: unknown;
        };
        Relationships: [
          {
            foreignKeyName: "ical_conflict_dismissals_feed_id_org_id_fkey";
            columns: ["feed_id", "org_id"];
            isOneToOne: false;
            referencedRelation: "ical_feeds";
            referencedColumns: ["id", "org_id"];
          },
          {
            foreignKeyName: "ical_conflict_dismissals_org_id_fkey";
            columns: ["org_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
        ];
      };
      sync_conflicts: {
        Row: {
          blocking_sources: Database["public"]["Enums"]["calendar_block_source"][];
          created_at: string;
          external_uid: string;
          feed_id: string;
          ical_blocked: boolean;
          id: string;
          org_id: string;
          period: unknown;
        };
        ComputedFields: never;
        Insert: {
          blocking_sources: Database["public"]["Enums"]["calendar_block_source"][];
          created_at?: string;
          external_uid: string;
          feed_id: string;
          ical_blocked?: boolean;
          id?: string;
          org_id: string;
          period: unknown;
        };
        Update: {
          blocking_sources?: Database["public"]["Enums"]["calendar_block_source"][];
          created_at?: string;
          external_uid?: string;
          feed_id?: string;
          ical_blocked?: boolean;
          id?: string;
          org_id?: string;
          period?: unknown;
        };
        Relationships: [
          {
            foreignKeyName: "sync_conflicts_feed_id_org_id_fkey";
            columns: ["feed_id", "org_id"];
            isOneToOne: false;
            referencedRelation: "ical_feeds";
            referencedColumns: ["id", "org_id"];
          },
          {
            foreignKeyName: "sync_conflicts_org_id_fkey";
            columns: ["org_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
        ];
      };
      unit_components: {
        Row: {
          child_unit_id: string;
          created_at: string;
          org_id: string;
          parent_unit_id: string;
          property_id: string;
        };
        Insert: {
          child_unit_id: string;
          created_at?: string;
          org_id: string;
          parent_unit_id: string;
          property_id: string;
        };
        Update: {
          child_unit_id?: string;
          created_at?: string;
          org_id?: string;
          parent_unit_id?: string;
          property_id?: string;
        };
        Relationships: [];
      };
      unit_price_overrides: {
        Row: {
          created_at: string;
          end_date: string;
          id: string;
          min_nights: number | null;
          nightly_cents: number;
          org_id: string;
          property_id: string;
          start_date: string;
          unit_id: string;
        };
        Insert: {
          created_at?: string;
          end_date: string;
          id?: string;
          min_nights?: number | null;
          nightly_cents: number;
          org_id: string;
          property_id: string;
          start_date: string;
          unit_id: string;
        };
        Update: {
          created_at?: string;
          end_date?: string;
          id?: string;
          min_nights?: number | null;
          nightly_cents?: number;
          org_id?: string;
          property_id?: string;
          start_date?: string;
          unit_id?: string;
        };
        Relationships: [];
      };
      unit_rates: {
        Row: {
          created_at: string;
          extra_guest_cents: number;
          id: string;
          min_nights: number;
          nightly_cents: number;
          org_id: string;
          property_id: string;
          season_id: string | null;
          unit_id: string;
          updated_at: string;
          weekend_nightly_cents: number | null;
        };
        ComputedFields: never;
        Insert: {
          created_at?: string;
          extra_guest_cents?: number;
          id?: string;
          min_nights?: number;
          nightly_cents: number;
          org_id: string;
          property_id: string;
          season_id?: string | null;
          unit_id: string;
          updated_at?: string;
          weekend_nightly_cents?: number | null;
        };
        Update: {
          created_at?: string;
          extra_guest_cents?: number;
          id?: string;
          min_nights?: number;
          nightly_cents?: number;
          org_id?: string;
          property_id?: string;
          season_id?: string | null;
          unit_id?: string;
          updated_at?: string;
          weekend_nightly_cents?: number | null;
        };
        Relationships: [
          {
            foreignKeyName: "unit_rates_org_id_fkey";
            columns: ["org_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "unit_rates_season_scope_fkey";
            columns: ["season_id", "property_id", "org_id"];
            isOneToOne: false;
            referencedRelation: "seasons";
            referencedColumns: ["id", "property_id", "org_id"];
          },
          {
            foreignKeyName: "unit_rates_unit_scope_fkey";
            columns: ["unit_id", "property_id", "org_id"];
            isOneToOne: false;
            referencedRelation: "units";
            referencedColumns: ["id", "property_id", "org_id"];
          },
        ];
      };
      units: {
        Row: {
          bathrooms: number;
          bed_details_en: string;
          bed_details_es: string;
          bedrooms: number;
          beds: number;
          description_en: string;
          description_es: string;
          showcase_type: string;
          sort_order: number;
          active: boolean;
          created_at: string;
          id: string;
          included_guests: number;
          kind: Database["public"]["Enums"]["unit_kind"];
          max_guests: number;
          name: string;
          org_id: string;
          property_id: string;
          updated_at: string;
        };
        ComputedFields: never;
        Insert: {
          bathrooms?: number;
          bed_details_en?: string;
          bed_details_es?: string;
          bedrooms?: number;
          beds?: number;
          description_en?: string;
          description_es?: string;
          showcase_type?: string;
          sort_order?: number;
          active?: boolean;
          created_at?: string;
          id?: string;
          included_guests: number;
          kind: Database["public"]["Enums"]["unit_kind"];
          max_guests: number;
          name: string;
          org_id: string;
          property_id: string;
          updated_at?: string;
        };
        Update: {
          bathrooms?: number;
          bed_details_en?: string;
          bed_details_es?: string;
          bedrooms?: number;
          beds?: number;
          description_en?: string;
          description_es?: string;
          showcase_type?: string;
          sort_order?: number;
          active?: boolean;
          created_at?: string;
          id?: string;
          included_guests?: number;
          kind?: Database["public"]["Enums"]["unit_kind"];
          max_guests?: number;
          name?: string;
          org_id?: string;
          property_id?: string;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "units_org_id_fkey";
            columns: ["org_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "units_property_org_fkey";
            columns: ["property_id", "org_id"];
            isOneToOne: false;
            referencedRelation: "properties";
            referencedColumns: ["id", "org_id"];
          },
        ];
      };
      whatsapp_rules: {
        Row: {
          enabled: boolean;
          id: string;
          kind: string;
          offset_days: number;
          org_id: string;
          updated_at: string;
          window_end: number;
          window_start: number;
        };
        ComputedFields: never;
        Insert: {
          enabled?: boolean;
          id?: string;
          kind: string;
          offset_days?: number;
          org_id: string;
          updated_at?: string;
          window_end?: number;
          window_start?: number;
        };
        Update: {
          enabled?: boolean;
          id?: string;
          kind?: string;
          offset_days?: number;
          org_id?: string;
          updated_at?: string;
          window_end?: number;
          window_start?: number;
        };
        Relationships: [
          {
            foreignKeyName: "whatsapp_rules_org_id_fkey";
            columns: ["org_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
        ];
      };
      message_templates: {
        Row: {
          anchor: string | null;
          body_en: string;
          body_es: string;
          id: string;
          key: string;
          offset_days: number | null;
          org_id: string;
          title: string;
          updated_at: string;
        };
        ComputedFields: never;
        Insert: {
          anchor?: string | null;
          body_en: string;
          body_es: string;
          id?: string;
          key: string;
          offset_days?: number | null;
          org_id: string;
          title: string;
          updated_at?: string;
        };
        Update: {
          anchor?: string | null;
          body_en?: string;
          body_es?: string;
          id?: string;
          key?: string;
          offset_days?: number | null;
          org_id?: string;
          title?: string;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "message_templates_org_id_fkey";
            columns: ["org_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
        ];
      };
      message_house_info: {
        Row: {
          checkin_time: string | null;
          checkout_time: string | null;
          contact_phone: string | null;
          door_code: string | null;
          location_url: string | null;
          org_id: string;
          rules_en: string | null;
          rules_es: string | null;
          updated_at: string;
          wifi_name: string | null;
          wifi_password: string | null;
        };
        ComputedFields: never;
        Insert: {
          checkin_time?: string | null;
          checkout_time?: string | null;
          contact_phone?: string | null;
          door_code?: string | null;
          location_url?: string | null;
          org_id: string;
          rules_en?: string | null;
          rules_es?: string | null;
          updated_at?: string;
          wifi_name?: string | null;
          wifi_password?: string | null;
        };
        Update: {
          checkin_time?: string | null;
          checkout_time?: string | null;
          contact_phone?: string | null;
          door_code?: string | null;
          location_url?: string | null;
          org_id?: string;
          rules_en?: string | null;
          rules_es?: string | null;
          updated_at?: string;
          wifi_name?: string | null;
          wifi_password?: string | null;
        };
        Relationships: [
          {
            foreignKeyName: "message_house_info_org_id_fkey";
            columns: ["org_id"];
            isOneToOne: true;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
        ];
      };
      stay_details: {
        Row: {
          arrival_time: string | null;
          booking_id: string | null;
          created_at: string;
          external_uid: string | null;
          feed_id: string | null;
          guest_name: string | null;
          guest_phone: string | null;
          id: string;
          lang: string;
          note: string | null;
          org_id: string;
          party_size: number | null;
          phone_last4: string | null;
          ref_code: string | null;
          remind_on: string | null;
          requests: string[];
          updated_at: string;
        };
        ComputedFields: never;
        Insert: {
          arrival_time?: string | null;
          booking_id?: string | null;
          created_at?: string;
          external_uid?: string | null;
          feed_id?: string | null;
          guest_name?: string | null;
          guest_phone?: string | null;
          id?: string;
          lang?: string;
          note?: string | null;
          org_id: string;
          party_size?: number | null;
          phone_last4?: string | null;
          ref_code?: string | null;
          remind_on?: string | null;
          requests?: string[];
          updated_at?: string;
        };
        Update: {
          arrival_time?: string | null;
          booking_id?: string | null;
          created_at?: string;
          external_uid?: string | null;
          feed_id?: string | null;
          guest_name?: string | null;
          guest_phone?: string | null;
          id?: string;
          lang?: string;
          note?: string | null;
          org_id?: string;
          party_size?: number | null;
          phone_last4?: string | null;
          ref_code?: string | null;
          remind_on?: string | null;
          requests?: string[];
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "stay_details_booking_fkey";
            columns: ["booking_id", "org_id"];
            isOneToOne: true;
            referencedRelation: "bookings";
            referencedColumns: ["id", "org_id"];
          },
          {
            foreignKeyName: "stay_details_feed_fkey";
            columns: ["feed_id"];
            isOneToOne: false;
            referencedRelation: "ical_feeds";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "stay_details_org_id_fkey";
            columns: ["org_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
        ];
      };
      whatsapp_inbox: {
        Row: {
          auto_replied_at: string | null;
          body: string;
          created_at: string;
          from_phone: string;
          id: string;
          msg_type: string;
          org_id: string;
          profile_name: string | null;
          read_at: string | null;
          received_at: string;
          wamid: string;
        };
        ComputedFields: never;
        Insert: {
          auto_replied_at?: string | null;
          body?: string;
          created_at?: string;
          from_phone: string;
          id?: string;
          msg_type: string;
          org_id: string;
          profile_name?: string | null;
          read_at?: string | null;
          received_at: string;
          wamid: string;
        };
        Update: {
          auto_replied_at?: string | null;
          body?: string;
          created_at?: string;
          from_phone?: string;
          id?: string;
          msg_type?: string;
          org_id?: string;
          profile_name?: string | null;
          read_at?: string | null;
          received_at?: string;
          wamid?: string;
        };
        Relationships: [
          {
            foreignKeyName: "whatsapp_inbox_org_id_fkey";
            columns: ["org_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
        ];
      };
      whatsapp_optin_texts: {
        Row: { body: string; lang: string; version: string };
        ComputedFields: never;
        Insert: { body: string; lang: string; version: string };
        Update: { body?: string; lang?: string; version?: string };
        Relationships: [];
      };
      whatsapp_optins: {
        Row: {
          booking_id: string;
          granted_at: string;
          id: string;
          lang: string;
          org_id: string;
          revoked_at: string | null;
          source: string;
          text_shown: string;
          text_version: string;
        };
        ComputedFields: never;
        Insert: {
          booking_id: string;
          granted_at?: string;
          id?: string;
          lang: string;
          org_id: string;
          revoked_at?: string | null;
          source?: string;
          text_shown: string;
          text_version: string;
        };
        Update: {
          booking_id?: string;
          granted_at?: string;
          id?: string;
          lang?: string;
          org_id?: string;
          revoked_at?: string | null;
          source?: string;
          text_shown?: string;
          text_version?: string;
        };
        Relationships: [
          {
            foreignKeyName: "whatsapp_optins_booking_fkey";
            columns: ["booking_id", "org_id"];
            isOneToOne: true;
            referencedRelation: "bookings";
            referencedColumns: ["id", "org_id"];
          },
          {
            foreignKeyName: "whatsapp_optins_org_id_fkey";
            columns: ["org_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
        ];
      };
      whatsapp_outbox: {
        Row: {
          attempted_at: string | null;
          booking_id: string;
          created_at: string;
          id: string;
          kind: string;
          org_id: string;
          outcome: string | null;
          updated_at: string;
        };
        ComputedFields: never;
        Insert: {
          attempted_at?: string | null;
          booking_id: string;
          created_at?: string;
          id?: string;
          kind: string;
          org_id: string;
          outcome?: string | null;
          updated_at?: string;
        };
        Update: {
          attempted_at?: string | null;
          booking_id?: string;
          created_at?: string;
          id?: string;
          kind?: string;
          org_id?: string;
          outcome?: string | null;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "whatsapp_outbox_booking_fkey";
            columns: ["booking_id", "org_id"];
            isOneToOne: false;
            referencedRelation: "bookings";
            referencedColumns: ["id", "org_id"];
          },
          {
            foreignKeyName: "whatsapp_outbox_org_id_fkey";
            columns: ["org_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
        ];
      };
      whatsapp_messages: {
        Row: {
          booking_id: string | null;
          created_at: string;
          error_code: string | null;
          id: string;
          language: string;
          mode: string;
          org_id: string;
          status: string;
          status_at: string;
          template: string;
          wamid: string;
        };
        ComputedFields: never;
        Insert: {
          booking_id?: string | null;
          created_at?: string;
          error_code?: string | null;
          id?: string;
          language: string;
          mode: string;
          org_id: string;
          status?: string;
          status_at?: string;
          template: string;
          wamid: string;
        };
        Update: {
          booking_id?: string | null;
          created_at?: string;
          error_code?: string | null;
          id?: string;
          language?: string;
          mode?: string;
          org_id?: string;
          status?: string;
          status_at?: string;
          template?: string;
          wamid?: string;
        };
        Relationships: [
          {
            foreignKeyName: "whatsapp_messages_booking_fkey";
            columns: ["booking_id", "org_id"];
            isOneToOne: false;
            referencedRelation: "bookings";
            referencedColumns: ["id", "org_id"];
          },
          {
            foreignKeyName: "whatsapp_messages_org_id_fkey";
            columns: ["org_id"];
            isOneToOne: false;
            referencedRelation: "organizations";
            referencedColumns: ["id"];
          },
        ];
      };
    };
    Views: {
      [_ in never]: never;
    };
    Functions: {
      sync_airbnb_receivables: { Args: { p_org_id: string; p_rows: Json }; Returns: Json };

      assistant_consume: { Args: { p_org_id: string; p_limit: number }; Returns: Json };
      assistant_record_tokens: { Args: { p_org_id: string; p_input: number; p_output: number }; Returns: undefined };
      assistant_usage_summary: { Args: { p_org_id: string }; Returns: Json };
"create_house_guide_link":
{ Args: { "p_expires_at": string,"p_label": string,"p_org_id": string,"p_password": string,"p_token_hash": string }; Returns: string
                           },
"read_house_guide":
{ Args: { "p_host": string,"p_session_hash": string,"p_token_hash": string }; Returns: Json
                           },
"read_house_inventory":
{ Args: { "p_host": string,"p_session_hash": string,"p_token_hash": string }; Returns: Json
                           },
"register_verified_hero_video":
{ Args: { "p_org_id": string,"p_path": string,"p_user_id": string }; Returns: boolean
                           },
"revoke_house_guide_link":
{ Args: { "p_id": string,"p_org_id": string }; Returns: boolean
                           },
"save_hero_media":
{ Args: { "p_mode": string,"p_org_id": string,"p_video_path": string }; Returns: boolean
                           },
"save_house_guide":
{ Args: { "p_content": Json,"p_org_id": string,"p_publish": boolean,"p_version": number }; Returns: number
                           },
"unlock_house_guide":
{ Args: { "p_host": string,"p_password": string,"p_session_hash": string,"p_token_hash": string }; Returns: boolean
                           }
      check_public_rate_limit: {
        Args: { p_key_hash: string; p_limit: number; p_scope: string; p_window_seconds: number };
        Returns: boolean;
      };
      cron_settle_booking_email: {
        Args: { p_attempt?: number; p_id: string; p_outcome: string };
        Returns: undefined;
      };
      cron_claim_booking_email: {
        Args: { p_arrival_days?: number };
        Returns: Json;
      };
      cron_claim_owner_digest: {
        Args: { p_from_hour?: number };
        Returns: Json;
      };
      cron_settle_owner_digest: {
        Args: { p_attempt?: number; p_date: string; p_org_id: string; p_outcome: string };
        Returns: undefined;
      };
      set_whatsapp_rule: {
        Args: {
          p_enabled: boolean;
          p_kind: string;
          p_offset_days: number;
          p_org_id: string;
          p_window_end: number;
          p_window_start: number;
        };
        Returns: undefined;
      };
      cron_purge_stay_details: {
        Args: { p_days?: number };
        Returns: number;
      };
      save_message_template: {
        Args: { p_anchor: string | null; p_body_en: string; p_body_es: string; p_key: string; p_offset: number | null; p_org_id: string; p_title: string };
        Returns: undefined;
      };
      delete_message_template: {
        Args: { p_key: string; p_org_id: string };
        Returns: undefined;
      };
      save_message_house_info: {
        Args: {
          p_checkin: string; p_checkout: string; p_contact_phone: string; p_door_code: string; p_location_url: string; p_org_id: string;
          p_rules_en: string; p_rules_es: string; p_wifi_name: string; p_wifi_password: string;
        };
        Returns: undefined;
      };
      dismiss_ical_conflict: {
        Args: { p_org_id: string; p_conflict_id: string };
        Returns: boolean;
      };
      restore_ical_conflict: {
        Args: { p_org_id: string; p_dismissal_id: string };
        Returns: boolean;
      };
      fill_airbnb_stay_details: {
        // SD-1140 additive RPC; maintained manually while local Docker is unavailable.
        Args: { p_org_id: string; p_code: string; p_name: string; p_phone: string; p_party: number | null };
        Returns: string;
      };
      import_airbnb_stay_details: {
        Args: { p_org_id: string; p_rows: Json };
        Returns: Json;
      };
      match_airbnb_stay_details: {
        // SD-1155 additive RPC; Docker unavailable for local generation.
        Args: { p_org_id: string; p_rows: Json; p_apply: boolean };
        Returns: Json;
      };
      save_stay_details: {
        // The function has no defaults: every argument is sent, the ones that do not apply as null.
        Args: {
          p_arrival: string;
          p_booking_id: string | null;
          p_external_uid: string | null;
          p_feed_id: string | null;
          p_lang: string;
          p_name: string;
          p_note: string;
          p_org_id: string;
          p_party: number | null;
          p_phone: string;
          p_remind_on: string | null;
          p_requests: string[];
        };
        Returns: undefined;
      };
      record_inbound_whatsapp: {
        Args: { p_auto_reply: boolean; p_at: string; p_body: string; p_from: string; p_name?: string; p_type: string; p_wamid: string };
        Returns: Json;
      };
      revoke_whatsapp_optins: {
        Args: { p_from: string };
        Returns: number;
      };
      mark_whatsapp_inbox_read: {
        Args: { p_org_id: string };
        Returns: undefined;
      };
      cron_claim_whatsapp_message: {
        Args: { p_arrival_days?: number };
        Returns: Json;
      };
      cron_settle_whatsapp_message: {
        Args: { p_id: string; p_outcome: string };
        Returns: undefined;
      };
      cron_purge_whatsapp: {
        Args: { p_days?: number };
        Returns: Json;
      };
      update_manual_calendar_block: {
        Args: { p_org_id: string; p_block_id: string; p_note: string; p_reason?: string };
        Returns: undefined;
      };
      create_calendar_booking: {
        Args: {
          p_replace_block_id?: string;
          p_channel?: Database["public"]["Enums"]["finance_channel"];
          p_channel_ref?: string;
          p_agreed_total_cents?: number;
          p_booking_id?: string;
          p_check_in: string;
          p_check_out: string;
          p_fx_rate_pen?: number;
          p_guest_email?: string;
          p_guest_name?: string;
          p_guest_phone?: string;
          p_guests: number;
          p_lang?: string;
          p_note?: string;
          p_org_id: string;
          p_paid_cents?: number;
          p_payment_id?: string;
          p_payment_method?: Database["public"]["Enums"]["payment_method"];
          p_payment_reference?: string;
          p_remind_on?: string;
          p_unit_id: string;
        };
        Returns: Json;
      };
      create_checkout_booking: {
        Args: {
          p_guest_email: string;
          p_guest_name: string;
          p_guest_phone: string;
          p_lang: string;
          p_token: string;
          p_whatsapp_opt_in: boolean;
          p_whatsapp_text_version: string;
        };
        Returns: Json;
      };
      create_manual_booking: {
        Args: {
          p_check_in: string;
          p_check_out: string;
          p_guest_email: string | null;
          p_guest_name: string;
          p_guest_phone?: string;
          p_guests: number;
          p_lang?: string;
          p_org_id: string;
          p_unit_id: string;
        };
        Returns: Json;
      };
      record_manual_payment: {
        Args: {
          p_amount_cents: number;
          p_booking_id: string;
          p_fx_rate_pen?: number;
          p_method: Database["public"]["Enums"]["payment_method"];
          p_org_id: string;
          p_payment_id?: string;
          p_reference?: string;
        };
        Returns: Json;
      };
      create_localized_booking_from_quote: {
        Args: {
          p_guest_email: string;
          p_guest_name: string;
          p_guest_phone?: string;
          p_lang?: string;
          p_token: string;
        };
        Returns: Json;
      };
      begin_ical_sync: {
        Args: { p_feed_id: string; p_org_id: string };
        Returns: Json;
      };
      cancel_booking: {
        Args: { p_booking_id: string; p_org_id: string; p_reason?: string };
        Returns: Json;
      };
      complete_ical_rental: {
        Args: {
          p_amount_cents: number;
          p_block_id: string;
          p_cleaning_cents?: number;
          p_currency: Database["public"]["Enums"]["currency_code"];
          p_fx_rate_pen?: number;
          p_guests?: number;
          p_occurred_on: string;
          p_org_id: string;
        };
        Returns: Json;
      };
      confirm_payment: {
        Args: { p_fx_rate_pen?: number; p_org_id: string; p_payment_id: string };
        Returns: Json;
      };
      confirm_recurring_expense: {
        Args: {
          p_amount_cents: number;
          p_currency: Database["public"]["Enums"]["currency_code"];
          p_fx_rate_pen?: number;
          p_month: string;
          p_occurred_on?: string;
          p_org_id: string;
          p_recurring_id: string;
        };
        Returns: {
          out_created: boolean;
          out_entry_id: string;
        }[];
      };
      create_booking_from_quote: {
        Args: {
          p_guest_email: string;
          p_guest_name: string;
          p_guest_phone?: string;
          p_token: string;
        };
        Returns: Json;
      };
      create_manual_calendar_block: {
        Args: {
          p_end: string;
          p_note?: string;
          p_org_id: string;
          p_reason?: string;
          p_start: string;
          p_unit_id: string;
        };
        Returns: string;
      };
      create_public_quote: {
        Args: { p_check_in: string; p_check_out: string; p_guests: number; p_host: string; p_unit_id: string };
        Returns: Json;
      };
      create_quote: {
        Args: {
          p_breakdown: Json;
          p_check_in: string;
          p_check_out: string;
          p_deposit_cents: number;
          p_guests: number;
          p_org_id: string;
          p_total_cents: number;
          p_unit_id: string;
          p_valid_hours?: number;
        };
        Returns: Json;
      };
      create_rental_entries: {
        Args: {
          p_amount_cents: number;
          p_channel: Database["public"]["Enums"]["finance_channel"];
          p_cleaning_cents?: number;
          p_commission_cents?: number;
          p_currency: Database["public"]["Enums"]["currency_code"];
          p_fx_rate_pen?: number;
          p_guest_name?: string;
          p_guests?: number;
          p_note?: string;
          p_occurred_on: string;
          p_org_id: string;
          p_payment_method?: Database["public"]["Enums"]["finance_payment_method"];
          p_receipt_path?: string;
          p_stay_end: string;
          p_stay_start: string;
          p_unit_id: string;
        };
        Returns: string;
      };
      cron_begin_ical_sync: { Args: { p_feed_id: string }; Returns: Json };
      cron_claim_ical_alert: {
        Args: { p_feed_id: string; p_kind: string };
        Returns: Json;
      };
      cron_claim_voucher_purge: {
        Args: { p_id: string; p_snapshot: Json };
        Returns: boolean;
      };
      cron_finish_ical_sync: {
        Args: {
          p_error?: string;
          p_events: Json;
          p_feed_id: string;
          p_token: string;
        };
        Returns: boolean;
      };
      cron_list_due_ical_feeds: {
        Args: { p_limit?: number };
        Returns: { feed_id: string }[];
      };
      cron_list_voucher_purge: {
        Args: Record<PropertyKey, never>;
        Returns: Json;
      };
      cron_settle_ical_alert: {
        Args: { p_claim_id: string; p_delivered: boolean; p_feed_id: string };
        Returns: undefined;
      };
      delete_finance_entry: {
        Args: { p_entry_id: string; p_org_id: string };
        Returns: string[];
      };
      delete_manual_calendar_block: {
        Args: { p_block_id: string; p_org_id: string };
        Returns: undefined;
      };
      expire_holds: { Args: Record<PropertyKey, never>; Returns: number };
      finish_ical_sync: {
        Args: {
          p_error?: string;
          p_events: Json;
          p_feed_id: string;
          p_org_id: string;
          p_token: string;
        };
        Returns: boolean;
      };
      get_booking_payment_info: {
        Args: { p_host: string; p_token: string };
        Returns: Json;
      };
      get_booking_status: {
        Args: { p_host: string; p_token: string };
        Returns: Json;
      };
      get_ical_export: { Args: { p_token: string }; Returns: Json };
      get_public_unit_availability: {
        Args: {
          p_from: string;
          p_property_id: string;
          p_to: string;
          p_unit_id: string;
        };
        Returns: {
          end_date: string;
          start_date: string;
        }[];
      };
      get_quote_checkout: {
        Args: { p_host: string; p_token: string };
        Returns: Json;
      };
      health_snapshot: { Args: Record<PropertyKey, never>; Returns: Json };
      import_airbnb_history: {
        Args: { p_fx_rate_pen?: number; p_org_id: string; p_rows: Json };
        Returns: Json;
      };
      import_finance_rows: {
        Args: { p_fx_rate_pen?: number; p_org_id: string; p_rows: Json };
        Returns: Json;
      };
      set_exclusive_occupancy: {
        Args: { p_enabled: boolean; p_org_id: string; p_property_id: string };
        Returns: Json;
      };
      set_unit_components: {
        Args: { p_child_unit_ids: string[]; p_org_id: string; p_parent_unit_id: string };
        Returns: Json;
      };
      set_unit_price_range: {
        Args: { p_end: string; p_min_nights: number | null; p_nightly_cents: number; p_org_id: string; p_start: string; p_unit_id: string };
        Returns: Json;
      };
      clear_unit_price_range: {
        Args: { p_end: string; p_org_id: string; p_start: string; p_unit_id: string };
        Returns: Json;
      };
      import_units_and_rates: {
        Args: { p_org_id: string; p_rows: Json };
        Returns: Json;
      };
      list_ical_rentals_to_complete: {
        Args: { p_org_id: string };
        Returns: {
          block_id: string;
          channel: string;
          currency: Database["public"]["Enums"]["currency_code"];
          stay_end: string;
          stay_start: string;
          suggested_cleaning_cents: number;
          unit_id: string;
          unit_name: string;
        }[];
      };
      log_whatsapp_message: {
        Args: {
          p_booking_id?: string;
          p_language: string;
          p_mode: string;
          p_org_id: string;
          p_template: string;
          p_wamid: string;
        };
        Returns: string;
      };
      record_whatsapp_status: {
        Args: { p_at?: string; p_error_code?: string; p_status: string; p_wamid: string };
        Returns: string;
      };
      regenerate_ical_token: {
        Args: { p_feed_id: string; p_org_id: string };
        Returns: string;
      };
      reject_payment: {
        Args: { p_org_id: string; p_payment_id: string; p_reason?: string };
        Returns: Json;
      };
      reorder_amenities: {
        Args: { p_ids: string[]; p_property_id: string };
        Returns: number;
      };
      reorder_distances: {
        Args: { p_ids: string[]; p_property_id: string };
        Returns: number;
      };
      reorder_photos: {
        Args: { p_ids: string[]; p_property_id: string; p_space_id?: string };
        Returns: number;
      };
      reorder_spaces: {
        Args: { p_ids: string[]; p_property_id: string };
        Returns: number;
      };
      set_hero_photo: {
        Args: { p_photo_id: string; p_property_id: string };
        Returns: number;
      };
      submit_payment_voucher: {
        Args: {
          p_host: string;
          p_method: Database["public"]["Enums"]["payment_method"];
          p_reference?: string;
          p_token: string;
          p_voucher_path: string;
        };
        Returns: Json;
      };
    };
    Enums: {
      booking_status: "pending_payment" | "confirmed" | "cancelled" | "expired";
      calendar_block_source: "booking" | "ical" | "manual";
      currency_code: "PEN" | "USD";
      fee_kind: "per_stay" | "per_night" | "per_guest";
      finance_channel: "direct" | "airbnb" | "booking" | "other";
      finance_kind: "income" | "expense";
      finance_payment_method:
        "cash" | "bank_transfer" | "yape_plin" | "card" | "platform" | "other";
      finance_source: "manual" | "booking" | "ical" | "airbnb_csv" | "csv_import";
      ical_channel: "airbnb" | "booking" | "vrbo" | "other";
      membership_role: "owner" | "staff";
      payment_account_kind: "yape" | "plin" | "bank_account";
      payment_method:
        "yape" | "plin" | "bank_transfer" | "mercado_pago" | "cash";
      payment_status: "pending_review" | "approved" | "rejected";
      photo_role: "hero" | "gallery" | "room";
      space_category: "pool" | "rooms" | "common" | "outdoor";
      unit_kind: "entire_place" | "room";
    };
    CompositeTypes: {
      [_ in never]: never;
    };
  };
};

type DatabaseWithoutInternals = Omit<Database, "__InternalSupabase">;

type DefaultSchema = DatabaseWithoutInternals[Extract<
  keyof Database,
  "public"
>];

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
  : DefaultSchemaTableNameOrOptions extends keyof (DefaultSchema["Tables"] &
        DefaultSchema["Views"])
    ? (DefaultSchema["Tables"] &
        DefaultSchema["Views"])[DefaultSchemaTableNameOrOptions] extends {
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
    | keyof DefaultSchema["CompositeTypes"]
    | { schema: keyof DatabaseWithoutInternals },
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
  graphql_public: {
    Enums: {},
  },
  public: {
    Enums: {
      booking_status: ["pending_payment", "confirmed", "cancelled", "expired"],
      calendar_block_source: ["booking", "ical", "manual"],
      currency_code: ["PEN", "USD"],
      fee_kind: ["per_stay", "per_night", "per_guest"],
      finance_channel: ["direct", "airbnb", "booking", "other"],
      finance_kind: ["income", "expense"],
      finance_payment_method: [
        "cash",
        "bank_transfer",
        "yape_plin",
        "card",
        "platform",
        "other",
      ],
      finance_source: ["manual", "booking", "ical", "airbnb_csv", "csv_import"],
      ical_channel: ["airbnb", "booking", "vrbo", "other"],
      membership_role: ["owner", "staff"],
      payment_account_kind: ["yape", "plin", "bank_account"],
      payment_method: ["yape", "plin", "bank_transfer", "mercado_pago", "cash"],
      payment_status: ["pending_review", "approved", "rejected"],
      photo_role: ["hero", "gallery", "room"],
      space_category: ["pool", "rooms", "common", "outdoor"],
      unit_kind: ["entire_place", "room"],
    },
  },
} as const;
