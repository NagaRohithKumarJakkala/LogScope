FROM clickhouse/clickhouse-server:24.3
COPY schemas/ /docker-entrypoint-initdb.d/
COPY config.xml /etc/clickhouse-server/config.d/custom.xml
COPY users.xml /etc/clickhouse-server/users.d/custom.xml
COPY clickhouse-client /usr/local/bin/clickhouse-client
RUN chmod 0755 /usr/local/bin/clickhouse-client
EXPOSE 15011 15012 9363                    
