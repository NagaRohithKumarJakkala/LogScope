FROM grafana/grafana:10.4.1
COPY provisioning/ /etc/grafana/provisioning/
COPY dashboards/ /etc/grafana/dashboards/
# Strip UTF-8 BOM from JSON files — Grafana's JSON parser rejects BOM chars
USER root
RUN for f in /etc/grafana/dashboards/*.json; do \
      if head -c3 "$f" | od -An -tx1 | grep -q 'ef bb bf'; then \
        tail -c +4 "$f" > "$f.tmp" && mv "$f.tmp" "$f"; \
      fi; \
    done
USER grafana
