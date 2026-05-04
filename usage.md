## to start ml-pipeline

```
cd ml-pipeline

docker compose up -d
```
## to start ingestion pipeline
```
cd ingestion-layer

docker compose up -d
```
this may take 1 to 2 minutes depending on environment


## to start frontend 

```
cd frontend

docker compose up -d
```
## to use log collector

```
cd log-collector
cargo run -- wizard
```
(there are other options but using wizard is most tested)
and select required option and go to the created folder for configs and

```
docker compose up -d
```
