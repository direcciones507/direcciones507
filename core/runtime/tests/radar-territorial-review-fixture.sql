CREATE SCHEMA ad507;
CREATE TABLE ad507.users(id uuid PRIMARY KEY,status text NOT NULL);
CREATE TABLE ad507.user_roles(user_id uuid REFERENCES ad507.users(id),role text,PRIMARY KEY(user_id,role));
CREATE TABLE ad507.audit_log(id bigserial PRIMARY KEY,actor_user_id uuid REFERENCES ad507.users(id),actor_type text,action text,entity_type text,entity_id text,after_json jsonb);
INSERT INTO ad507.users VALUES('00000000-0000-4000-8000-000000000001','ACTIVE'),('00000000-0000-4000-8000-000000000002','ACTIVE');
INSERT INTO ad507.user_roles VALUES('00000000-0000-4000-8000-000000000001','ADMIN'),('00000000-0000-4000-8000-000000000002','CLIENT');
